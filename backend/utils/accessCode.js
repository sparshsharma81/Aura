import config from '../config/env.js';

import { verifyTotp } from './totp.js';

/**
 * Rotating security codes with brute-force protection.
 *  - Explore: a site-wide code derived from ACCESS_CODE (shown live to the admin).
 *  - Private accounts: each owner's personal follow code (see user.controller).
 * Codes change every minute (TOTP); the server never sends them to anyone but their owner.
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

/**
 * Verifies a submitted rotating code against `secret`.
 * @param {string} userId  who is trying (attempts are limited per user + scope)
 * @param {string} scope   e.g. 'explore' or `follow:<ownerId>`
 * @returns {{ ok: true } | { ok: false, code: string, message: string }}
 */
export const checkRotatingCode = (userId, scope, secret, submitted) => {
  if (!secret) {
    return { ok: false, code: ACCESS_ERRORS.NOT_CONFIGURED, message: 'This security code is not set up.' };
  }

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

  const value = typeof submitted === 'string' ? submitted.trim() : '';
  if (!value) return { ok: false, code: ACCESS_ERRORS.REQUIRED, message: 'Please enter the security code.' };

  if (verifyTotp(secret, value)) {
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
        message: `Incorrect or expired code. ${left} attempt${left === 1 ? '' : 's'} left.`,
      }
    : {
        ok: false,
        code: ACCESS_ERRORS.LOCKED,
        message: `Too many incorrect attempts. Try again in ${minutesLeft(updated)} minute(s).`,
      };
};

/** Secret for the site-wide Explore code (derived from ACCESS_CODE). */
export const exploreSecret = () => (config.accessCode ? `explore:${config.accessCode}` : null);
