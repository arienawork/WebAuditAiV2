import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { runSiteCheck } from './api/sitecheck.js';

function localAuditApiPlugin() {
  return {
    name: 'local-audit-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');

      server.middlewares.use('/api/sitecheck', async (req, res) => {
        try {
          const parsed = new URL(req.url || '', 'http://localhost');
          const rawUrl = (parsed.searchParams.get('url') || '').trim();
          const result = await runSiteCheck(rawUrl);
          res.statusCode = result.ok ? 200 : 422;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result));
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Site check failed' }));
        }
      });

      server.middlewares.use('/api/pagespeed', async (req, res) => {
        try {
          const parsed = new URL(req.url || '', 'http://localhost');
          const rawUrl = (parsed.searchParams.get('url') || '').trim();
          const strategy = parsed.searchParams.get('strategy') === 'desktop' ? 'desktop' : 'mobile';
          const apiKey = env.PAGESPEED_API_KEY || process.env.PAGESPEED_API_KEY || '';

          if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: { message: 'Missing or invalid target url' } }));
            return;
          }

          const params = new URLSearchParams({ url: rawUrl, strategy });
          params.append('category', 'performance');
          params.append('category', 'accessibility');
          params.append('category', 'seo');
          params.append('category', 'best-practices');
          if (apiKey && apiKey !== '[SENSITIVE]') params.append('key', apiKey);

          const upstream = await fetch(
            `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`
          );
          const body = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(body);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: err?.message || 'Proxy error' } }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localAuditApiPlugin()],
});
