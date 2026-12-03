export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: { message: 'Method not allowed' } });
  }

  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const strategy = req.query.strategy === 'desktop' ? 'desktop' : 'mobile';
  const userKey = typeof req.query.key === 'string' ? req.query.key.trim() : '';

  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ error: { message: 'Missing or invalid target url' } });
  }

  const apiKey = userKey || process.env.PAGESPEED_API_KEY || '';

  const ALLOWED_CATS = ['performance', 'accessibility', 'seo', 'best-practices'];
  const rawCats = typeof req.query.categories === 'string' ? req.query.categories.trim() : '';
  const requestedCats = rawCats
    ? rawCats
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter((c) => ALLOWED_CATS.includes(c))
    : ALLOWED_CATS;
  const categories = requestedCats.length > 0 ? requestedCats : ALLOWED_CATS;

  const params = new URLSearchParams({
    url: rawUrl,
    strategy,
  });
  categories.forEach((cat) => params.append('category', cat));
  if (apiKey) {
    params.append('key', apiKey);
  }

  const endpoint = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`;

  try {
    const upstream = await fetch(endpoint);
    const data = await upstream.json().catch(() => ({
      error: { message: `PageSpeed Insights HTTP ${upstream.status}` },
    }));
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(upstream.status).json(data);
  } catch (error) {
    return res.status(502).json({
      error: { message: error?.message || 'Failed to reach PageSpeed Insights API' },
    });
  }
}
