import mongoose from 'mongoose';

import { getRedisState, redis } from './redis.js';

const TIMEOUT_MS = 1000;

const withTimeout = (promise) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS} ms`)), TIMEOUT_MS),
    ),
  ]);

/** Runs `probe` and reports { status: 'up' | 'down', latencyMs, error? }. */
const check = async (probe) => {
  const started = process.hrtime.bigint();
  try {
    await withTimeout(probe());
    return { status: 'up', latencyMs: Number(process.hrtime.bigint() - started) / 1e6 };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Number(process.hrtime.bigint() - started) / 1e6,
      error: error.message,
    };
  }
};

/**
 * Redis: ping only when the client is ready. While ioredis is retrying, report "reconnecting"
 * with the attempt number and last error instead of a ping failure ("Stream isn't writeable").
 * A ready client that doesn't answer is "unresponsive" (the heartbeat will force a reconnect).
 */
const checkRedis = async () => {
  const info = getRedisState();
  if (info.state === 'disabled') return { status: 'disabled' };
  const details = { attempt: info.attempt, downForMs: info.downForMs, lastError: info.lastError };
  if (info.state === 'reconnecting')
    return { status: 'reconnecting', nextRetryMs: info.nextRetryMs, ...details };
  if (info.state === 'down') return { status: 'down', ...details };
  const ping = await check(() => redis.ping());
  return ping.status === 'up' ? ping : { ...ping, status: 'unresponsive' };
};

/**
 * GET /health and /api/health — checks MongoDB and Redis.
 *  200 { status: 'ok' }        both up
 *  200 { status: 'degraded' }  Redis reconnecting/unresponsive/disabled (the app falls back to MongoDB)
 *  503 { status: 'error' }     MongoDB down
 * `database` is kept for clients of the previous version of this endpoint.
 */
export const healthCheck = async (req, res) => {
  const [mongo, cache] = await Promise.all([
    check(() => {
      if (mongoose.connection.readyState !== 1) throw new Error('not connected');
      return mongoose.connection.db.admin().ping();
    }),
    checkRedis(),
  ]);
  const status = mongo.status !== 'up' ? 'error' : cache.status === 'up' ? 'ok' : 'degraded';
  res.set('Cache-Control', 'no-store');
  res.status(status === 'error' ? 503 : 200).json({
    status,
    uptime: Math.round(process.uptime()),
    database: mongo.status === 'up' ? 'connected' : 'disconnected',
    checks: { mongodb: mongo, redis: cache },
  });
};
