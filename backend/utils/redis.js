import Redis from 'ioredis';

import config from '../config/env.js';
import { logger } from './logger.js';

/**
 * Shared Redis connection (cache + rate limiting). Redis is optional: with no REDIS_URL, or while
 * Redis is unreachable, every caller falls back to MongoDB / in-memory behaviour.
 *
 * - enableOfflineQueue: false: while disconnected, commands fail immediately instead of queueing
 *   (a request never waits for Redis to come back).
 * - commandTimeout: a slow Redis costs at most this long per command before the fallback runs.
 */
let client = null;
let ready = false;
const readyListeners = new Set();

if (config.redisUrl) {
  client = new Redis(config.redisUrl, {
    lazyConnect: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 250,
    connectTimeout: 2000,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  let wasDown = false;
  client.on('ready', () => {
    ready = true;
    logger.info(`[redis] ${wasDown ? 'Reconnected' : 'Connected'}`);
    readyListeners.forEach((listener) => listener({ reconnected: wasDown }));
  });
  client.on('end', () => {
    ready = false;
  });
  client.on('close', () => {
    if (ready) logger.warn('[redis] Connection lost; serving from MongoDB until it is back');
    if (ready) wasDown = true;
    ready = false;
  });
  // Errors are expected while Redis is down; log them once per outage, not per retry.
  client.on('error', (error) => {
    if (!wasDown && !ready) {
      logger.warn(`[redis] Unavailable (${error.code || error.message}); caching is disabled for now`);
      wasDown = true;
    }
  });
} else {
  logger.warn('[redis] REDIS_URL is not set: caching and shared rate limits are disabled');
}

export const redis = client;
export const isRedisReady = () => Boolean(client) && ready;
/** Runs `listener({ reconnected })` each time the connection becomes ready. */
export const onRedisReady = (listener) => readyListeners.add(listener);

export const closeRedis = async () => {
  if (client) await client.quit().catch(() => client.disconnect());
};
