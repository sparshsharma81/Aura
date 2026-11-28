import crypto from 'node:crypto';

/**
 * Time-based one-time codes (TOTP, RFC 6238), the same scheme authenticator
 * apps use. A code is derived from a secret + the current time window, so it
 * changes automatically and cannot be reused later.
 */

export const TOTP_STEP_SECONDS = 60; // a new code every minute
export const TOTP_DIGITS = 6;
const ACCEPTED_WINDOWS = 1; // also accept the previous/next minute (clock drift + time to share the code)

/** Random secret for a new user follow code (hex, 160 bits). */
export const generateTotpSecret = () => crypto.randomBytes(20).toString('hex');

/** Turns any string (hex secret or a configured passphrase) into a stable HMAC key. */
const keyFrom = (secret) =>
  /^[0-9a-f]{40}$/i.test(secret)
    ? Buffer.from(secret, 'hex')
    : crypto.createHash('sha256').update(secret).digest();

const codeForCounter = (key, counter) => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** TOTP_DIGITS;
  return String(binary).padStart(TOTP_DIGITS, '0');
};

const counterAt = (timeMs) => Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);

/** The current code and how many seconds until it changes. */
export const currentTotp = (secret, now = Date.now()) => ({
  code: codeForCounter(keyFrom(secret), counterAt(now)),
  expiresIn: TOTP_STEP_SECONDS - (Math.floor(now / 1000) % TOTP_STEP_SECONDS),
  step: TOTP_STEP_SECONDS,
});

/** Checks a submitted code (spaces/dashes ignored) in constant time. */
export const verifyTotp = (secret, submitted, now = Date.now()) => {
  const value = String(submitted ?? '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(value) || value.length !== TOTP_DIGITS) return false;
  const key = keyFrom(secret);
  const counter = counterAt(now);
  let ok = false;
  for (let drift = -ACCEPTED_WINDOWS; drift <= ACCEPTED_WINDOWS; drift++) {
    const expected = codeForCounter(key, counter + drift);
    ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(value)) || ok;
  }
  return ok;
};
