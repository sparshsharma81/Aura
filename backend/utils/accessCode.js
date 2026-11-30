import crypto from 'node:crypto';

import config from '../config/env.js';

/**
 * Simple numeric security codes with brute-force protection.
 *  - Explore: the site-wide ACCESS_CODE from .env (e.g. 4826).
 *  - Private accounts: each owner's own follow code (stored hashed, see user.controller).
 * 5 wrong attempts lock that person out of that code for 15 minutes.
 */

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

/** `${userId}:${scope}` -> { failures, firstFailureAt } (in-memory; resets on restart). */
const failedAttempts = new Map();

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

export const sendAccessError = (res, { code, message }) =>
  res.status(statusFor[code] || 403).json({ success: false, code, message });

const minutesLeft = (entry) =>
  Math.max(1, Math.ceil((entry.firstFailureAt + LOCKOUT_MS - Date.now()) / 60000));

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
 * @returns {Promise<{ ok: true } | { ok: false, code: string, message: string }>}
 */
export const checkCode = async (userId, scope, submitted, verify) => {
  const key = `${userId}:${scope}`;
  let entry = failedAttempts.get(key);
  if (entry && Date.now() - entry.firstFailureAt > LOCKOUT_MS) {
    failedAttempts.delete(key);
    entry = undefined;
  }
  if (entry && entry.failures >= MAX_FAILED_ATTEMPTS) {
    return {
      ok: false,
      code: ACCESS_ERRORS.LOCKED,
      message: `Too many incorrect attempts. Try again in ${minutesLeft(entry)} minute(s).`,
    };
  }

  const value = normalizeCode(submitted);
  if (!value) return { ok: false, code: ACCESS_ERRORS.REQUIRED, message: 'Please enter the code.' };

  if (await verify(value)) {
    failedAttempts.delete(key);
    return { ok: true };
  }

  const updated = entry
    ? { ...entry, failures: entry.failures + 1 }
    : { failures: 1, firstFailureAt: Date.now() };
  failedAttempts.set(key, updated);
  const left = MAX_FAILED_ATTEMPTS - updated.failures;
  return left > 0
    ? {
        ok: false,
        code: ACCESS_ERRORS.INVALID,
        message: `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.`,
      }
    : {
        ok: false,
        code: ACCESS_ERRORS.LOCKED,
        message: `Too many incorrect attempts. Try again in ${minutesLeft(updated)} minute(s).`,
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
