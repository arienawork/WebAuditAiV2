import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { runSiteCheck } from './api/sitecheck.js';

function localAuditApiPlugin() {
  return {
    name: 'local-audit-api',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');

      server.middlewares.use('/api/visual-locate', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        try {
          const rawBody = await new Promise((resolve) => {
            let data = '';
            req.on('data', (chunk) => (data += chunk));
            req.on('end', () => resolve(data));
          });
          const body = JSON.parse(rawBody || '{}');
          const rawUrl = (body.url || '').trim();
          const items = Array.isArray(body.items) ? body.items.slice(0, 12) : [];

          if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || items.length === 0) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Invalid request' }));
            return;
          }

          const { chromium } = await import('@playwright/test');
          const browser = await chromium.launch();
          try {
            const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
            await page.goto(rawUrl, { waitUntil: 'networkidle', timeout: 14000 }).catch(() =>
              page.goto(rawUrl, { waitUntil: 'domcontentloaded', timeout: 10000 })
            );
            await page.waitForTimeout(500);

            const images = {};
            for (const item of items) {
              if (!item?.id || !item?.selectors?.length) continue;
              try {
                let targetBox = null;
                for (const sel of item.selectors) {
                  const loc = page.locator(sel).first();
                  if ((await loc.count()) > 0) {
                    await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
                    await page.waitForTimeout(150);
                    const b = await loc.boundingBox();
                    if (b && b.width >= 8 && b.height >= 8) {
                      targetBox = b;
                      break;
                    }
                  }
                }
                if (!targetBox) continue;

                const labelText = item.tag || 'FIX HERE';
                await page.evaluate(({ x, y, w, h, label }) => {
                  document.getElementById('__webaudit_hl__')?.remove();
                  const overlay = document.createElement('div');
                  overlay.id = '__webaudit_hl__';
                  overlay.style.cssText = `
                    position: fixed;
                    left: ${Math.max(0, x - 4)}px;
                    top: ${Math.max(0, y - 4)}px;
                    width: ${Math.min(1276, w + 8)}px;
                    height: ${Math.min(756, h + 8)}px;
                    border: 3px solid #FF3B5C;
                    background: rgba(255, 59, 92, 0.13);
                    z-index: 2147483647;
                    pointer-events: none;
                    box-sizing: border-box;
                  `;
                  const badge = document.createElement('div');
                  badge.textContent = label;
                  badge.style.cssText = `
                    position: absolute;
                    left: -3px;
                    top: ${y >= 28 ? '-24px' : `${Math.min(h + 4, 720)}px`};
                    background: #FF3B5C;
                    color: #FFFFFF;
                    font: bold 11px/1 monospace;
                    padding: 5px 8px;
                    letter-spacing: 0.03em;
                    white-space: nowrap;
                  `;
                  overlay.appendChild(badge);
                  document.body.appendChild(overlay);
                }, { x: targetBox.x, y: targetBox.y, w: targetBox.width, h: targetBox.height, label: labelText });

                const padX = 110;
                const padY = 80;
                const clipX = Math.max(0, Math.floor(targetBox.x - padX));
                const clipY = Math.max(0, Math.floor(targetBox.y - padY));
                const clipW = Math.min(1280 - clipX, Math.max(460, Math.ceil(targetBox.width + padX * 2)));
                const clipH = Math.min(760 - clipY, Math.max(220, Math.min(460, Math.ceil(targetBox.height + padY * 2))));

                const buf = await page.screenshot({
                  type: 'jpeg',
                  quality: 84,
                  clip: { x: clipX, y: clipY, width: Math.max(20, clipW), height: Math.max(20, clipH) },
                });
                images[item.id] = `data:image/jpeg;base64,${buf.toString('base64')}`;

                await page.evaluate(() => {
                  document.getElementById('__webaudit_hl__')?.remove();
                });
              } catch {
                // Skip non-renderable element
              }
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, images }));
          } finally {
            await browser.close();
          }
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Visual locate failed' }));
        }
      });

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

          const ALLOWED_CATS = ['performance', 'accessibility', 'seo', 'best-practices'];
          const rawCats = (parsed.searchParams.get('categories') || '').trim();
          const requestedCats = rawCats
            ? rawCats
                .split(',')
                .map((c) => c.trim().toLowerCase())
                .filter((c) => ALLOWED_CATS.includes(c))
            : ALLOWED_CATS;
          const categories = requestedCats.length > 0 ? requestedCats : ALLOWED_CATS;

          const params = new URLSearchParams({ url: rawUrl, strategy });
          categories.forEach((cat) => params.append('category', cat));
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
