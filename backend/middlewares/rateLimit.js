import { rateLimit } from 'express-rate-limit';

import config from '../config/env.js';

const limitExceeded = (req, res) =>
  res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });

/**
 * General API limiter: 1000 requests per IP per 15 minutes (infinite scroll, stories and chat
 * make many small requests; people on the same network share an IP). Explore images are
 * excluded: a page of thumbnails would otherwise use up the budget.
 */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  skip: (req) => config.rateLimitDisabled || req.path.startsWith('/v1/explore/image/'),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limitExceeded,
});

/** Stricter limiter for login/registration to slow down credential stuffing. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skip: () => config.rateLimitDisabled,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limitExceeded,
});
