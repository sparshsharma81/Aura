import { isRedisReady, onRedisReady, redis, reportRedisResult } from './redis.js';

/**
 * Read-through JSON cache on Redis. Every function degrades to a no-op/miss when Redis is not
 * configured, down, or slow, so callers always fall back to MongoDB.
 *
 * Keys (all under the `cache:` prefix):
 *   post:<id>                      a post as returned by the API (author populated)
 *   profile:<userId>               viewer-independent part of a profile + first page of its grid
 *   rel:<userId>                   block/mute lists of a user
 *   access:<userId>                isPrivate + followers (who may see the user's posts)
 *   feed:gen                       generation counter; bumping it invalidates every feed page
 *   feed:<gen>:<viewer>:<cursor>   ids of one feed page (posts are hydrated from post:<id>)
 *   feedauthors:<gen>:<viewer>     ids of the authors whose posts the viewer may see
 */
const PREFIX = 'cache:';

export const TTL = Object.freeze({
  post: 120,
  feedPage: 60,
  feedAuthors: 300,
  profile: 120,
  relationships: 120,
  access: 300,
});

export const cacheStats = { hits: 0, misses: 0, errors: 0 };

const key = (name) => PREFIX + name;
const fail = (error) => {
  cacheStats.errors += 1;
  reportRedisResult(error);
  return null;
};

export const cacheGet = async (name) => {
  if (!isRedisReady()) return null;
  try {
    const raw = await redis.get(key(name));
    reportRedisResult();
    return raw === null ? null : JSON.parse(raw);
  } catch (error) {
    return fail(error);
  }
};

/** Values for `names`, in order; null for misses. */
export const cacheMGet = async (names) => {
  if (!names.length) return [];
  if (!isRedisReady()) return names.map(() => null);
  try {
    const raws = await redis.mget(names.map(key));
    reportRedisResult();
    return raws.map((raw) => (raw === null ? null : JSON.parse(raw)));
  } catch (error) {
    fail(error);
    return names.map(() => null);
  }
};

/** Stores `[name, value]` pairs with one round trip. */
export const cacheSetMany = async (entries, ttlSeconds) => {
  if (!entries.length || !isRedisReady()) return;
  try {
    const pipeline = redis.pipeline();
    for (const [name, value] of entries) pipeline.set(key(name), JSON.stringify(value), 'EX', ttlSeconds);
    await pipeline.exec();
  } catch (error) {
    fail(error);
  }
};

export const cacheSet = (name, value, ttlSeconds) => cacheSetMany([[name, value]], ttlSeconds);

export const cacheDel = async (...names) => {
  const keys = names.filter(Boolean).map(key);
  if (!keys.length || !isRedisReady()) return;
  try {
    await redis.unlink(...keys);
  } catch (error) {
    fail(error);
  }
};

/**
 * Returns `{ value, hit }`: the cached value, or `loader()`'s result (stored for `ttlSeconds`).
 * null/undefined results are not cached (no negative caching).
 */
export const cachedWithStatus = async (name, ttlSeconds, loader) => {
  const cachedValue = await cacheGet(name);
  if (cachedValue !== null) {
    cacheStats.hits += 1;
    return { value: cachedValue, hit: true };
  }
  cacheStats.misses += 1;
  const value = await loader();
  if (value !== null && value !== undefined) await cacheSet(name, value, ttlSeconds);
  return { value, hit: false };
};

export const cached = async (name, ttlSeconds, loader) =>
  (await cachedWithStatus(name, ttlSeconds, loader)).value;

/** Current feed generation, or null when the cache is unavailable (then feeds are not cached). */
export const getFeedGen = async () => {
  if (!isRedisReady()) return null;
  try {
    return (await redis.get(key('feed:gen'))) || '0';
  } catch (error) {
    return fail(error);
  }
};

/** Deletes every cache key (not rate-limit counters). Used after outages and bulk admin deletes. */
export const purgeCache = async () => {
  if (!isRedisReady()) return;
  try {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX}*`, 'COUNT', 500);
      if (keys.length) await redis.unlink(...keys);
      cursor = next;
    } while (cursor !== '0');
  } catch (error) {
    fail(error);
  }
};

// Invalidations that failed while Redis was down could leave stale entries: start clean.
onRedisReady(({ reconnected }) => {
  if (reconnected) purgeCache();
});

/** Invalidation entry points, called after the corresponding MongoDB write succeeded. */
export const invalidate = {
  /** A post's likes, comments, caption or existence changed. */
  post: (postId, authorId) => cacheDel(`post:${postId}`, authorId && `profile:${authorId}`),
  /** Posts by an author changed in bulk (e.g. new avatar shown on each). */
  posts: (postIds) => cacheDel(...postIds.map((id) => `post:${id}`)),
  /** A user's profile, follows, follow requests, privacy or block/mute lists changed. */
  users: (...userIds) =>
    cacheDel(...userIds.filter(Boolean).flatMap((id) => [`profile:${id}`, `rel:${id}`, `access:${id}`])),
  /** Which posts appear in feeds changed (new/deleted post, follow, block, mute, privacy). */
  feeds: async () => {
    if (!isRedisReady()) return;
    try {
      await redis.incr(key('feed:gen'));
    } catch (error) {
      fail(error);
    }
  },
};
