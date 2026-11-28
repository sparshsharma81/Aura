const NEKOS_API = 'https://nekos.best/api/v2/neko';

/**
 * GET /api/v1/explore?amount=9 — Explore gallery images.
 * Proxied through the backend so the content is only reachable after the
 * security code was entered (requireUnlock runs before this handler).
 */
export const getExploreImages = async (req, res) => {
  const amount = Math.min(Math.max(Number.parseInt(req.query.amount, 10) || 9, 1), 20);

  let response;
  try {
    response = await fetch(`${NEKOS_API}?amount=${amount}`, { signal: AbortSignal.timeout(8000) });
  } catch {
    return res.status(502).json({ success: false, message: 'Could not load images. Please try again.' });
  }
  if (!response.ok) {
    return res.status(502).json({ success: false, message: 'Image service is unavailable right now.' });
  }

  const data = await response.json();
  const results = (data.results || []).map(({ url, artist_name, artist_href, source_url }) => ({
    url,
    artistName: artist_name,
    artistUrl: artist_href,
    sourceUrl: source_url,
  }));

  return res.status(200).json({ success: true, results });
};
