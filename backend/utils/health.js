import mongoose from 'mongoose';

import { redis } from './redis.js';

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
 * GET /health and /api/health — pings MongoDB and Redis.
 *  200 { status: 'ok' }        both up
 *  200 { status: 'degraded' }  Redis down or not configured (the app falls back to MongoDB)
 *  503 { status: 'error' }     MongoDB down
 * `database` is kept for clients of the previous version of this endpoint.
 */
export const healthCheck = async (req, res) => {
  const [mongo, cache] = await Promise.all([
    check(() => {
      if (mongoose.connection.readyState !== 1) throw new Error('not connected');
      return mongoose.connection.db.admin().ping();
    }),
    redis ? check(() => redis.ping()) : Promise.resolve({ status: 'disabled' }),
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
