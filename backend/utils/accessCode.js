import crypto from 'node:crypto';

import config from '../config/env.js';

/**
 * Simple numeric security codes with brute-force protection.
 *  - Explore: the site-wide ACCESS_CODE from .env (e.g. 4826).
 *  - Private accounts: each owner's own follow code (stored hashed, see user.controller).
 * 5 wrong attempts within 15 minutes lock that person out of that code for 15 minutes.
 */

const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

/**
 * `${userId}:${scope}` -> { attempts, windowStart, lockedUntil }
 * In-memory: resets on restart and is per process (use Redis if you run several instances).
 * `attempts` counts checks that failed or are still being verified, so parallel
 * requests cannot all slip past the limit while a slow verify (bcrypt) is running.
 */
const attempts = new Map();

const isStale = (entry, now) =>
  (!entry.lockedUntil || entry.lockedUntil <= now) && now - entry.windowStart > ATTEMPT_WINDOW_MS;

// Drop entries nobody came back for, so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) if (isStale(entry, now)) attempts.delete(key);
}, SWEEP_INTERVAL_MS).unref();

export const ACCESS_ERRORS = Object.freeze({
  REQUIRED: 'ACCESS_CODE_REQUIRED',
  INVALID: 'ACCESS_CODE_INVALID',
  LOCKED: 'ACCESS_CODE_LOCKED',
  NOT_CONFIGURED: 'ACCESS_CODE_NOT_CONFIGURED',
});

const statusFor = {
  [ACCESS_ERRORS.REQUIRED]: 403,
  [ACCESS_ERRORS.INVALID]: 403,
  [ACCESS_ERRORS.LOCKED]: 429,
  [ACCESS_ERRORS.NOT_CONFIGURED]: 503,
};

export const sendAccessError = (res, { code, message, retryAfter, attemptsLeft }) => {
  if (retryAfter) res.set('Retry-After', String(retryAfter));
  return res.status(statusFor[code] || 403).json({
    success: false,
    code,
    message,
    ...(retryAfter !== undefined && { retryAfter }),
    ...(attemptsLeft !== undefined && { attemptsLeft }),
  });
};

const lockedResult = (lockedUntil) => {
  const seconds = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000));
  const minutes = Math.ceil(seconds / 60);
  return {
    ok: false,
    code: ACCESS_ERRORS.LOCKED,
    message: `Too many incorrect attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    retryAfter: seconds,
  };
};

/** Normalizes what the user typed (spaces and dashes are ignored). */
export const normalizeCode = (value) => String(value ?? '').replace(/[\s-]/g, '');

/** Constant-time string comparison. */
export const safeEqual = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

/**
 * Checks a submitted code with lockout.
 * @param {string} userId  who is trying (attempts are limited per user + scope)
 * @param {string} scope   e.g. 'explore' or `follow:<ownerId>`
 * @param {(code: string) => boolean | Promise<boolean>} verify  returns true for the right code
 * @returns {Promise<{ ok: true } | { ok: false, code: string, message: string, retryAfter?: number, attemptsLeft?: number }>}
 */
export const checkCode = async (userId, scope, submitted, verify) => {
  const value = normalizeCode(submitted);
  const key = `${userId}:${scope}`;
  const now = Date.now();

  let entry = attempts.get(key);
  if (entry && isStale(entry, now)) {
    attempts.delete(key);
    entry = undefined;
  }
  if (entry?.lockedUntil > now) return lockedResult(entry.lockedUntil);
  if (entry?.attempts >= MAX_FAILED_ATTEMPTS) return lockedResult(now + LOCKOUT_MS); // checks still in flight

  if (!value) return { ok: false, code: ACCESS_ERRORS.REQUIRED, message: 'Please enter the code.' };

  // Reserve this attempt *before* the (possibly slow) verify, synchronously, so
  // concurrent requests see it. Released on success, kept on failure.
  if (!entry) {
    entry = { attempts: 0, windowStart: now, lockedUntil: 0 };
    attempts.set(key, entry);
  }
  entry.attempts += 1;

  let valid;
  try {
    valid = Boolean(await verify(value));
  } catch (err) {
    entry.attempts -= 1; // our failure, not the user's
    throw err;
  }

  if (valid) {
    attempts.delete(key);
    return { ok: true };
  }

  const attemptsLeft = MAX_FAILED_ATTEMPTS - entry.attempts;
  if (attemptsLeft <= 0) {
    entry.lockedUntil ||= Date.now() + LOCKOUT_MS;
    return lockedResult(entry.lockedUntil);
  }
  return {
    ok: false,
    code: ACCESS_ERRORS.INVALID,
    message: `Incorrect code. ${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left.`,
    attemptsLeft,
  };
};

/** Explore code check (ACCESS_CODE from .env). */
export const checkExploreCode = (userId, submitted) => {
  if (!config.accessCode) {
    return Promise.resolve({
      ok: false,
      code: ACCESS_ERRORS.NOT_CONFIGURED,
      message: 'Explore is not set up (ACCESS_CODE is missing on the server).',
    });
  }
  return checkCode(userId, 'explore', submitted, (value) =>
    safeEqual(value, normalizeCode(config.accessCode)),
  );
};
