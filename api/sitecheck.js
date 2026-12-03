// Vercel Serverless Function: Real Public URL SEO & Website Health Check
// Includes strict SSRF protection, robots.txt & sitemap.xml checks, HTML SEO parsing, and broken internal link sampling.

function isBlockedHost(hostname) {
  const h = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '0.0.0.0' || h === '::1') return true;
  if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return true;
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

async function fetchWithTimeout(url, options = {}, ms = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function runSiteCheck(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
    return { ok: false, error: 'Blocked private or unsupported URL.' };
  }

  const origin = parsed.origin;
  const headers = { 'User-Agent': 'WebAuditAI/2.0 (+https://webaudit-ai-v2.vercel.app)' };

  const [pageRes, robotsRes, sitemapRes] = await Promise.allSettled([
    fetchWithTimeout(parsed.href, { headers, redirect: 'follow' }, 8000),
    fetchWithTimeout(`${origin}/robots.txt`, { headers, redirect: 'follow' }, 4000),
    fetchWithTimeout(`${origin}/sitemap.xml`, { headers, redirect: 'follow' }, 4000),
  ]);

  if (pageRes.status !== 'fulfilled') {
    return { ok: false, error: 'Could not fetch website HTML (timeout or blocked automated access).' };
  }

  const response = pageRes.value;
  const finalUrl = response.url || parsed.href;
  let finalParsed = parsed;
  try {
    finalParsed = new URL(finalUrl);
    if (isBlockedHost(finalParsed.hostname)) {
      return { ok: false, error: 'Redirect to private network blocked.' };
    }
  } catch {
    // keep original parsed
  }

  const html = await response.text();
  const status = response.status;
  const isHttps = finalParsed.protocol === 'https:';

  // Lightweight HTML parsing (no heavy DOM dependency required in serverless runtime)
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const metaDescMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i);
  const metaDescription = metaDescMatch ? metaDescMatch[1].trim() : '';

  const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const hasCanonical = /<link[^>]+rel=["']canonical["']/i.test(html);
  const hasOgTitle = /<meta[^>]+property=["']og:title["']/i.test(html);
  const hasOgDesc = /<meta[^>]+property=["']og:description["']/i.test(html);
  const hasNoindex = /<meta[^>]+name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html);
  const navBlockMatch = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi) || [];
  const headerBlockMatch = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/gi) || [];
  const navHtml = navBlockMatch.join(' ') || headerBlockMatch.join(' ');
  const navLinkCount = (navHtml.match(/<a\b[^>]+href=/gi) || []).length;
  const hasNavMenu = navBlockMatch.length > 0 || navLinkCount >= 2;
  const hasSiteSearch =
    /<input\b[^>]*(?:type=["']search["']|placeholder=["'][^"']*search[^"']*["']|aria-label=["'][^"']*search[^"']*["']|name=["'](q|s|search|query)["'])|role=["']search["']/i.test(
      html
    );

  const h1Matches = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi) || [];
  const h2Matches = html.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi) || [];
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const missingAltImgs = imgTags.filter((tag) => !/\balt=["'][^"']+["']/i.test(tag));
  const imgsMissingAlt = missingAltImgs.length;
  const missingAltSnippets = missingAltImgs.slice(0, 3).map((t) => t.replace(/\s+/g, ' ').slice(0, 220));

  // Button functionality & accessibility checks
  const buttonMatches = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/gi) || [];
  const totalButtons = buttonMatches.length;
  const unlabeledButtonTags = buttonMatches.filter((btn) => {
    const hasAriaOrTitle = /\b(aria-label|title)=["'][^"']+["']/i.test(btn);
    const innerText = btn
      .replace(/^<button\b[^>]*>/i, '')
      .replace(/<\/button>$/i, '')
      .replace(/<[^>]+>/g, '')
      .trim();
    return !hasAriaOrTitle && !innerText;
  });
  const unlabeledButtons = unlabeledButtonTags.length;
  const unlabeledButtonSnippets = unlabeledButtonTags
    .slice(0, 3)
    .map((b) => b.replace(/\s+/g, ' ').slice(0, 220));

  const clickableDivTags = html.match(/<(?:div|span)\b[^>]*\bonclick=[^>]*>/gi) || [];
  const clickableDivSpans = clickableDivTags.length;
  const clickableDivSnippets = clickableDivTags.slice(0, 3).map((t) => t.replace(/\s+/g, ' ').slice(0, 220));

  const deadActionLinkTags =
    html.match(/<a\b[^>]*href=["'](?:#|javascript:void\(0\)|javascript:;|)["'][^>]*>[\s\S]*?<\/a>/gi) || [];
  const deadActionLinks = deadActionLinkTags.length;
  const deadLinkSnippets = deadActionLinkTags
    .slice(0, 3)
    .map((t) => t.replace(/\s+/g, ' ').slice(0, 220));

  const robotsOk = robotsRes.status === 'fulfilled' && robotsRes.value.ok;
  const sitemapOk = sitemapRes.status === 'fulfilled' && sitemapRes.value.ok;

  // Sample up to 6 internal links to check for broken 404/5xx pages
  const hrefMatches = [...html.matchAll(/<a\b[^>]+href=["']([^"'#]+)["']/gi)].map((m) => m[1]);
  const internalUrls = [];
  const seen = new Set([finalUrl]);
  for (const href of hrefMatches) {
    if (internalUrls.length >= 6) break;
    if (/^(mailto:|tel:|javascript:)/i.test(href)) continue;
    try {
      const resolved = new URL(href, finalUrl);
      if (resolved.origin === finalParsed.origin && !seen.has(resolved.href)) {
        seen.add(resolved.href);
        internalUrls.push(resolved.href);
      }
    } catch {
      // ignore invalid href
    }
  }

  const linkChecks = await Promise.allSettled(
    internalUrls.map(async (linkUrl) => {
      const res = await fetchWithTimeout(linkUrl, { method: 'HEAD', headers, redirect: 'follow' }, 3500);
      return { url: linkUrl, status: res.status, ok: res.ok || res.status === 405 };
    })
  );

  const checkedLinks = linkChecks
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);
  const brokenLinks = checkedLinks.filter((l) => !l.ok && l.status >= 400);

  // Strip scripts & inline event handlers so browser axe-core can safely inspect DOM in a sandboxed iframe
  const sanitizedHtml = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .slice(0, 180000);

  return {
    ok: true,
    finalUrl,
    status,
    isHttps,
    title,
    metaDescription,
    hasViewport,
    hasCanonical,
    hasOgTags: hasOgTitle || hasOgDesc,
    hasNoindex,
    h1Count: h1Matches.length,
    h2Count: h2Matches.length,
    totalImages: imgTags.length,
    imgsMissingAlt,
    robotsOk,
    sitemapOk,
    linksChecked: checkedLinks.length,
    internalLinkCount: internalUrls.length,
    hasNavMenu,
    navLinkCount,
    hasSiteSearch,
    totalButtons,
    unlabeledButtons,
    clickableDivSpans,
    deadActionLinks,
    snippets: {
      missingAlt: missingAltSnippets,
      unlabeledButtons: unlabeledButtonSnippets,
      clickableDivs: clickableDivSnippets,
      deadLinks: deadLinkSnippets,
    },
    brokenLinks,
    sanitizedHtml,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).json({ ok: false, error: 'Missing url parameter' });
  }
  const result = await runSiteCheck(rawUrl);
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  return res.status(result.ok ? 200 : 422).json(result);
}
