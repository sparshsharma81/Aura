import { randomUUID } from 'node:crypto';

import pino from 'pino';
import { pinoHttp } from 'pino-http';

import config from '../config/env.js';

/**
 * Structured JSON logger. In development pipe through pino-pretty for readable output
 * (`npm run dev` does). Secrets in headers are never written.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || (config.isProduction ? 'info' : 'debug'),
  base: { service: 'aura-api' },
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    censor: '[redacted]',
  },
});

const REQUEST_ID = /^[\w.-]{1,64}$/;

/**
 * Per-request logging: one line per response with method, URL, status and `responseTime` (ms).
 * Each request gets an id (the caller's X-Request-Id when it is a safe token, else a UUID); it is
 * echoed in the X-Request-Id response header and available as `req.id` in pino / `req.log`.
 */
export const httpLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  // Called at the start (before requestContext runs: no user yet) and again on completion.
  customProps: (req) => (req.requestId && req.id ? { userId: req.id } : {}),
  customLogLevel: (req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/api/health' },
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});

/**
 * Runs right after httpLogger. pino-http stores the request id in `req.id`, but in this app
 * `req.id` means the authenticated user (set by isAuthenticated). The id is already bound to
 * `req.log`, so move it to `req.requestId` and leave `req.id` unset until authentication.
 */
export const requestContext = (req, res, next) => {
  req.requestId = req.id;
  req.id = undefined;
  next();
};
