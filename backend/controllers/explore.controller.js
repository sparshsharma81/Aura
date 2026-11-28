import sharp from 'sharp';

const NEKOS_API = 'https://nekos.best/api/v2/neko';
// Only files from this folder can be proxied (prevents using the proxy to fetch arbitrary URLs).
const NEKOS_IMAGE_BASE = 'https://nekos.best/api/v2/neko/';
const IMAGE_ID = /^[0-9a-f-]{36}\.(png|jpe?g|gif|webp)$/i;
const SIZES = { thumb: 640, full: 1440 };
// nekos.best rejects custom User-Agent strings, so keep Node's default one.
const UPSTREAM_HEADERS = { Accept: 'image/*' };

/** Small in-memory cache of resized images: key -> { buffer, at }. */
const cache = new Map();
const CACHE_LIMIT = 150;
const CACHE_TTL_MS = 60 * 60 * 1000;

const remember = (key, buffer) => {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, { buffer, at: Date.now() });
};

/**
 * GET /api/v1/explore?amount=9 — Explore gallery items.
 * Image URLs point at our own proxy, so pictures load from this site (no third-party
 * blocking / hotlink protection) and only for users who unlocked Explore.
 */
export const getExploreImages = async (req, res) => {
  const amount = Math.min(Math.max(Number.parseInt(req.query.amount, 10) || 9, 1), 20);

  let response;
  try {
    response = await fetch(`${NEKOS_API}?amount=${amount}`, {
      headers: { ...UPSTREAM_HEADERS, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return res.status(502).json({ success: false, message: 'Could not load images. Please try again.' });
  }
  if (!response.ok) {
    return res.status(502).json({ success: false, message: 'Image service is unavailable right now.' });
  }

  const data = await response.json();
  const results = (data.results || [])
    .map(({ url, artist_name, artist_href, source_url, dimensions }) => {
      const id = String(url || '').startsWith(NEKOS_IMAGE_BASE) ? url.slice(NEKOS_IMAGE_BASE.length) : '';
      if (!IMAGE_ID.test(id)) return null;
      return {
        id,
        url: `/api/v1/explore/image/${id}`,
        fullUrl: `/api/v1/explore/image/${id}?size=full`,
        width: dimensions?.width,
        height: dimensions?.height,
        artistName: artist_name,
        artistUrl: artist_href,
        sourceUrl: source_url,
      };
    })
    .filter(Boolean);

  return res.status(200).json({ success: true, results });
};

// Originals are large (1–5 MB PNGs). Download at most a few at a time so the first tiles
// arrive quickly, share in-flight downloads, and keep recent originals for the full-size view.
const MAX_PARALLEL_DOWNLOADS = 6;
const DOWNLOAD_TIMEOUT_MS = 30000;
let activeDownloads = 0;
const waiting = [];
const inFlight = new Map(); // id -> Promise<Buffer>
const originals = new Map(); // id -> { buffer, at } (small: only for opening an image large)

const withDownloadSlot = async (task) => {
  if (activeDownloads >= MAX_PARALLEL_DOWNLOADS) await new Promise((resolve) => waiting.push(resolve));
  activeDownloads++;
  try {
    return await task();
  } finally {
    activeDownloads--;
    waiting.shift()?.();
  }
};

const downloadOriginal = (id) => {
  const recent = originals.get(id);
  if (recent && Date.now() - recent.at < 10 * 60 * 1000) return Promise.resolve(recent.buffer);
  if (inFlight.has(id)) return inFlight.get(id);

  const promise = withDownloadSlot(async () => {
    const upstream = await fetch(`${NEKOS_IMAGE_BASE}${id}`, {
      headers: UPSTREAM_HEADERS,
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!upstream.ok) throw Object.assign(new Error('upstream'), { status: upstream.status });
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (originals.size >= 30) originals.delete(originals.keys().next().value);
    originals.set(id, { buffer, at: Date.now() });
    return buffer;
  }).finally(() => inFlight.delete(id));

  inFlight.set(id, promise);
  return promise;
};

/** GET /api/v1/explore/image/:id?size=thumb|full — resized WebP served from this site. */
export const getExploreImage = async (req, res) => {
  const { id } = req.params;
  if (!IMAGE_ID.test(id)) return res.status(400).json({ success: false, message: 'Invalid image' });
  const size = req.query.size === 'full' ? 'full' : 'thumb';
  const key = `${id}:${size}`;

  const send = (buffer) =>
    res
      .set({
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, max-age=3600',
        // Same-site pages (e.g. the Vite dev server on another port) may display it; other sites may not.
        'Cross-Origin-Resource-Policy': 'same-site',
      })
      .status(200)
      .send(buffer);

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return send(hit.buffer);

  let original;
  try {
    original = await downloadOriginal(id);
  } catch (error) {
    return res
      .status(error.status === 404 ? 404 : 502)
      .json({ success: false, message: 'Could not load the image' });
  }

  try {
    const buffer = await sharp(original)
      .resize({ width: SIZES[size], height: SIZES[size], fit: 'inside', withoutEnlargement: true })
      .webp({ quality: size === 'full' ? 85 : 75 })
      .toBuffer();
    remember(key, buffer);
    return send(buffer);
  } catch {
    return res.status(502).json({ success: false, message: 'Could not process the image' });
  }
};
