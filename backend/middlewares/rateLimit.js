import { rateLimit } from 'express-rate-limit';

const limitExceeded = (req, res) =>
  res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });

/** General API limiter: 300 requests per IP per 15 minutes. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limitExceeded,
});

/** Stricter limiter for login/registration to slow down credential stuffing. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: limitExceeded,
});
