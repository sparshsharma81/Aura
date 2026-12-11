import Redis from 'ioredis';

import config from '../config/env.js';
import { logger } from './logger.js';

/**
 * Shared Redis connection (cache + rate limiting). Redis is optional: with no REDIS_URL, or while
 * Redis is unreachable or reconnecting, callers fall back to MongoDB / in-memory behaviour.
 *
 * Reconnection, in layers:
 *  1. retryStrategy never gives up: exponential backoff with jitter, capped at MAX_BACKOFF_MS.
 *  2. reconnectOnError: READONLY (failover) and ECONNRESET replies force a reconnect.
 *  3. TCP keepAlive so idle connections through proxies/NAT (Render -> Upstash) stay open and dead
 *     peers are detected.
 *  4. Heartbeat: a PING every HEARTBEAT_MS; after HEARTBEAT_FAILURES failed pings the socket is
 *     treated as dead ("connected" but unresponsive) and a reconnect is forced.
 *  5. Watchdog: ioredis moves to the terminal "end" state, without calling retryStrategy, when the
 *     connector fails before a socket exists. If that happens we start connecting again.
 *
 * Commands never queue while disconnected (enableOfflineQueue: false): they fail at once and the
 * caller's fallback runs, so a request never waits for Redis to come back.
 */

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== '' ? Number(value) : fallback);

const MAX_BACKOFF_MS = num(process.env.REDIS_MAX_BACKOFF_MS, 10_000);
const HEARTBEAT_MS = num(process.env.REDIS_HEARTBEAT_MS, 15_000);
const HEARTBEAT_FAILURES = 2;
const COMMAND_TIMEOUT_MS = num(process.env.REDIS_COMMAND_TIMEOUT_MS, 1000);

/** Delay before reconnect attempt `times` (1-based): 200 ms doubling, capped, ±20% jitter. Never null. */
export const retryStrategy = (times) => {
  const base = Math.min(200 * 2 ** Math.min(Math.max(times, 1) - 1, 16), MAX_BACKOFF_MS);
  return Math.round(base * (0.8 + Math.random() * 0.4));
};

/** 2 = reconnect and resend the failed command; 1 = reconnect only; false = just report the error. */
export const reconnectOnError = (error) => {
  const message = String(error?.message || '');
  if (message.includes('READONLY')) return 2; // replica promoted/demoted: reconnect to the primary
  if (message.includes('ECONNRESET')) return 1;
  return false;
};

/** ioredis options for `url`. rediss:// (Upstash) gets TLS with SNI and certificate verification. */
export const buildRedisOptions = (url) => {
  const { protocol, hostname } = new URL(url);
  return {
    lazyConnect: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: COMMAND_TIMEOUT_MS,
    // A TLS handshake to a managed Redis in another region can take seconds.
    connectTimeout: 10_000,
    keepAlive: 10_000,
    noDelay: true,
    retryStrategy,
    reconnectOnError,
    ...(protocol === 'rediss:' ? { tls: { servername: hostname } } : {}),
  };
};

/** Host and scheme only: never log credentials from the URL. */
const describe = (url) => {
  const { protocol, hostname, port } = new URL(url);
  return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
};

const state = {
  attempt: 0,
  downSince: null,
  lastError: null,
  lastErrorAt: null,
  nextRetryMs: null,
  shuttingDown: false,
};

let client = null;
const readyListeners = new Set();
let consecutiveTimeouts = 0;
const TIMEOUTS_BEFORE_RECONNECT = 2;

if (config.redisUrl) {
  const target = describe(config.redisUrl);
  client = new Redis(config.redisUrl, buildRedisOptions(config.redisUrl));
  let everReady = false;
  let lastLoggedError = { key: null, at: 0 };

  const markDown = () => {
    state.downSince ??= Date.now();
  };

  client.on('connect', () => logger.info({ target }, '[redis] socket connected, waiting for ready'));

  client.on('ready', () => {
    const downForMs = state.downSince ? Date.now() - state.downSince : 0;
    logger.info(
      { target, attempts: state.attempt, downForMs },
      everReady ? '[redis] reconnected' : '[redis] connected',
    );
    const reconnected = everReady;
    everReady = true;
    wasReady = true;
    Object.assign(state, { attempt: 0, downSince: null, nextRetryMs: null, lastError: null });
    consecutiveTimeouts = 0;
    readyListeners.forEach((listener) => listener({ reconnected }));
  });

  let wasReady = false;
  client.on('close', () => {
    markDown();
    // Log the transition out of "ready" once; each retry is covered by the 'reconnecting' log.
    if (wasReady && !state.shuttingDown) {
      logger.warn({ target, lastError: state.lastError }, '[redis] connection lost; using fallbacks');
    }
    wasReady = false;
  });

  client.on('reconnecting', (delay) => {
    markDown();
    state.attempt += 1;
    state.nextRetryMs = delay;
    // Every attempt at first, then about once a minute so a long outage doesn't flood the logs.
    if (state.attempt <= 5 || state.attempt % 6 === 0) {
      logger.warn(
        { target, attempt: state.attempt, delayMs: delay, lastError: state.lastError },
        '[redis] reconnecting',
      );
    }
  });

  client.on('error', (error) => {
    // Connection failures arrive as AggregateError (IPv4 + IPv6 attempts) with an empty message.
    const cause = error.errors?.[0] || error;
    const message = error.message || cause.message || String(error);
    // A side effect of being disconnected, not a cause: keep the real error in lastError.
    if (message.includes("Stream isn't writeable")) return;
    const key = cause.code || error.code || message;
    state.lastError = key;
    state.lastErrorAt = Date.now();
    // Same error repeated during an outage: log it at most once a minute.
    if (key !== lastLoggedError.key || Date.now() - lastLoggedError.at > 60_000) {
      lastLoggedError = { key, at: Date.now() };
      logger.error({ target, code: cause.code || error.code, error: message }, '[redis] error');
    }
  });

  client.on('end', () => {
    markDown();
    if (state.shuttingDown) return;
    logger.error({ target, lastError: state.lastError }, '[redis] connection ended; watchdog will reconnect');
  });

  // Heartbeat + watchdog (unref'd: never keeps the process alive).
  let failedPings = 0;
  setInterval(async () => {
    if (state.shuttingDown) return;
    if (client.status === 'end') {
      logger.warn({ target }, '[redis] watchdog: restarting the connection');
      client.connect().catch(() => {}); // failures go through 'error' / retryStrategy
      return;
    }
    if (client.status !== 'ready') return;
    try {
      await client.ping();
      failedPings = 0;
    } catch (error) {
      failedPings += 1;
      state.lastError = `heartbeat: ${error.message}`;
      if (failedPings >= HEARTBEAT_FAILURES) {
        failedPings = 0;
        logger.warn({ target, lastError: state.lastError }, '[redis] heartbeat failed; forcing reconnect');
        client.disconnect(true); // true = reconnect via retryStrategy
      }
    }
  }, HEARTBEAT_MS).unref();
} else {
  logger.warn('[redis] REDIS_URL is not set: caching and shared rate limits are disabled');
}

export const redis = client;

/**
 * Callers report command outcomes. Consecutive timeouts mean the socket is open but nothing
 * answers (e.g. a silently dropped connection): force a reconnect instead of making every
 * request wait COMMAND_TIMEOUT_MS until the next heartbeat. Other errors don't count.
 */
export const reportRedisResult = (error) => {
  if (!client) return;
  if (!error || !String(error.message).includes('timed out')) {
    if (!error) consecutiveTimeouts = 0;
    return;
  }
  consecutiveTimeouts += 1;
  if (consecutiveTimeouts >= TIMEOUTS_BEFORE_RECONNECT && client.status === 'ready') {
    consecutiveTimeouts = 0;
    state.lastError = `commands: ${error.message}`;
    logger.warn({ lastError: state.lastError }, '[redis] commands timing out; forcing reconnect');
    client.disconnect(true);
  }
};

/** True only while commands can be sent; callers use their fallback otherwise. */
export const isRedisReady = () => client?.status === 'ready';

/** Runs `listener({ reconnected })` each time the connection becomes ready. */
export const onRedisReady = (listener) => readyListeners.add(listener);

/**
 * Connection state for /health:
 *  disabled (no REDIS_URL) | ready | reconnecting (retrying; fallbacks active) | down (not retrying)
 */
export const getRedisState = () => {
  if (!client) return { state: 'disabled' };
  const status = client.status;
  let summary = 'reconnecting';
  if (status === 'ready') summary = 'ready';
  else if (status === 'end' && state.shuttingDown) summary = 'down';
  return {
    state: summary,
    clientStatus: status,
    attempt: state.attempt,
    downForMs: state.downSince ? Date.now() - state.downSince : 0,
    nextRetryMs: summary === 'reconnecting' ? state.nextRetryMs : null,
    lastError: state.lastError,
  };
};

export const closeRedis = async () => {
  if (!client) return;
  state.shuttingDown = true;
  await client.quit().catch(() => client.disconnect());
};
