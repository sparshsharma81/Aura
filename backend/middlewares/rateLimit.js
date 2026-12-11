import { MemoryStore, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';

import config from '../config/env.js';
import { isRedisReady, redis, reportRedisResult } from '../utils/redis.js';

const limitExceeded = (req, res) =>
  res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });

/**
 * Rate-limit store shared by every server instance through Redis. While Redis is not configured
 * or unreachable it counts in process memory instead, so limits never switch off (fail closed
 * per instance rather than fail open).
 */
class RedisWithFallbackStore {
  constructor(prefix) {
    this.prefix = prefix;
    this.memory = new MemoryStore();
    this.redisStore = null;
    // Counters live outside this process when Redis is used.
    this.localKeys = false;
  }

  init(options) {
    this.options = options;
    this.memory.init(options);
  }

  /** The Redis store, created on first use (its constructor talks to Redis). */
  active() {
    if (!isRedisReady()) return null;
    if (!this.redisStore) {
      const store = new RedisStore({ sendCommand: (...args) => redis.call(...args), prefix: this.prefix });
      // Script loading is retried on use; don't let an early failure become an unhandled rejection.
      store.incrementScriptSha.catch(() => {});
      store.getScriptSha.catch(() => {});
      store.init(this.options);
      this.redisStore = store;
    }
    return this.redisStore;
  }

  async run(method, key) {
    const store = this.active();
    if (store) {
      try {
        const result = await store[method](key);
        reportRedisResult();
        return result;
      } catch (error) {
        reportRedisResult(error); // then fall through to the in-memory counter
      }
    }
    return this.memory[method](key);
  }

  get(key) {
    return this.run('get', key);
  }

  increment(key) {
    return this.run('increment', key);
  }

  decrement(key) {
    return this.run('decrement', key);
  }

  resetKey(key) {
    return this.run('resetKey', key);
  }
}

const limiter = ({ name, ...options }) =>
  rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: limitExceeded,
    store: new RedisWithFallbackStore(`rl:${name}:`),
    ...options,
    skip: (req, res) => config.rateLimitDisabled || Boolean(options.skip?.(req, res)),
  });

/**
 * General API limiter: 1000 requests per IP per 15 minutes (infinite scroll, stories and chat
 * make many small requests; people on the same network share an IP). Explore images are
 * excluded: a page of thumbnails would otherwise use up the budget.
 */
export const apiLimiter = limiter({
  name: 'api',
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  skip: (req) => req.path.startsWith('/v1/explore/image/'),
});

/** Stricter limiter for login/registration to slow down credential stuffing: 20 per IP per 15 min. */
export const authLimiter = limiter({
  name: 'auth',
  windowMs: 15 * 60 * 1000,
  limit: 20,
});

/**
 * Failed logins per account (any IP): 10 per 15 minutes, so a distributed brute force against one
 * account is slowed down too. Successful logins don't count. Runs after body validation.
 */
export const loginAccountLimiter = limiter({
  name: 'login-account',
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.body.email).toLowerCase(),
});

/** Direct messages: 30 per user per minute (keyed by account, so it also holds across devices). */
export const messageLimiter = limiter({
  name: 'message',
  windowMs: 60 * 1000,
  limit: 30,
  keyGenerator: (req) => req.id,
});
