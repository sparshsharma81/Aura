import sharp from 'sharp';

/**
 * Explore gallery.
 *
 * Images come from public anime-art APIs. Some of them (behind Cloudflare) can refuse requests
 * from cloud servers such as Render, so there are two providers: if one fails the other is used,
 * and the one that works is remembered. Images are proxied and resized by this server, so they
 * load from our own site and only for users who unlocked Explore.
 */

const REQUEST_TIMEOUT_MS = 8000;
// Keep Node's default User-Agent: some providers reject custom ones.
const JSON_HEADERS = { Accept: 'application/json' };
const IMAGE_HEADERS = { Accept: 'image/*' };

/** Hosts the image proxy may fetch from (prevents using it to fetch arbitrary URLs). */
const ALLOWED_IMAGE_HOSTS = new Set(['nekos.best', 'cdn.nekosia.cat']);

const providers = [
  {
    name: 'nekos.best',
    async fetch(amount) {
      const res = await fetch(`https://nekos.best/api/v2/neko?amount=${amount}`, {
        headers: JSON_HEADERS,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data.results || []).map((r) => ({
        imageUrl: r.url,
        artistName: r.artist_name,
        artistUrl: r.artist_href,
        sourceUrl: r.source_url,
      }));
    },
  },
  {
    name: 'nekosia.cat',
    async fetch(amount) {
      const res = await fetch(`https://api.nekosia.cat/api/v1/images/catgirl?count=${amount}`, {
        headers: JSON_HEADERS,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data.images || []).map((img) => ({
        imageUrl: img.image?.compressed?.url || img.image?.original?.url,
        artistName: img.attribution?.artist?.username,
        artistUrl: img.attribution?.artist?.profile,
        sourceUrl: img.source?.url,
      }));
    },
  },
];

let preferred = 0; // index of the provider that worked last

// Image ids are the base64url-encoded source URL (validated against the host allow-list).
const encodeId = (url) => Buffer.from(url).toString('base64url');
const decodeId = (id) => {
  if (!/^[A-Za-z0-9_-]{10,600}$/.test(id)) return null;
  try {
    const url = new URL(Buffer.from(id, 'base64url').toString());
    return url.protocol === 'https:' && ALLOWED_IMAGE_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
};

/** GET /api/v1/explore?amount=9 — gallery items (image URLs point at our proxy). */
export const getExploreImages = async (req, res) => {
  const amount = Math.min(Math.max(Number.parseInt(req.query.amount, 10) || 9, 1), 20);
  const order = [preferred, ...providers.map((_, i) => i).filter((i) => i !== preferred)];
  const failures = [];

  for (const index of order) {
    const provider = providers[index];
    try {
      const items = (await provider.fetch(amount)).filter((item) => decodeId(encodeId(item.imageUrl || '')));
      if (items.length === 0) throw new Error('no images in response');
      preferred = index;
      const results = items.map((item) => {
        const id = encodeId(item.imageUrl);
        return {
          id,
          url: `/api/v1/explore/image/${id}`,
          fullUrl: `/api/v1/explore/image/${id}?size=full`,
          artistName: item.artistName,
          artistUrl: item.artistUrl,
          sourceUrl: item.sourceUrl,
        };
      });
      return res.status(200).json({ success: true, provider: provider.name, results });
    } catch (error) {
      failures.push(`${provider.name}: ${error.message}`);
    }
  }

  // Visible in the server logs (e.g. Render › Logs) to diagnose blocked providers.
  console.error('[explore] All image providers failed:', failures.join(' | '));
  return res.status(502).json({
    success: false,
    message: 'The image services are not responding right now. Please try again in a moment.',
  });
};

// ---- Image proxy -----------------------------------------------------------------------------

const SIZES = { thumb: 640, full: 1440 };
const MAX_PARALLEL_DOWNLOADS = 6;
const DOWNLOAD_TIMEOUT_MS = 30000;

/** Resized images: key -> { buffer, at }. */
const cache = new Map();
const CACHE_LIMIT = 150;
const CACHE_TTL_MS = 60 * 60 * 1000;
const remember = (key, buffer) => {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, { buffer, at: Date.now() });
};

// Originals can be several MB. Download a few at a time so the first tiles arrive quickly,
// share in-flight downloads, and keep recent originals for the full-size view.
let activeDownloads = 0;
const waiting = [];
const inFlight = new Map();
const originals = new Map();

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

const downloadOriginal = (url) => {
  const recent = originals.get(url);
  if (recent && Date.now() - recent.at < 10 * 60 * 1000) return Promise.resolve(recent.buffer);
  if (inFlight.has(url)) return inFlight.get(url);

  const promise = withDownloadSlot(async () => {
    const upstream = await fetch(url, {
      headers: IMAGE_HEADERS,
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!upstream.ok) throw Object.assign(new Error(`HTTP ${upstream.status}`), { status: upstream.status });
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (originals.size >= 30) originals.delete(originals.keys().next().value);
    originals.set(url, { buffer, at: Date.now() });
    return buffer;
  }).finally(() => inFlight.delete(url));

  inFlight.set(url, promise);
  return promise;
};

/** GET /api/v1/explore/image/:id?size=thumb|full — resized WebP served from this site. */
export const getExploreImage = async (req, res) => {
  const url = decodeId(req.params.id);
  if (!url) return res.status(400).json({ success: false, message: 'Invalid image' });
  const size = req.query.size === 'full' ? 'full' : 'thumb';
  const key = `${url}:${size}`;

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
    original = await downloadOriginal(url);
  } catch (error) {
    console.error(`[explore] Image download failed (${new URL(url).hostname}): ${error.message}`);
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
