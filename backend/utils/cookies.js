import config from '../config/env.js';

/** Options shared by every cookie the API sets (session + security unlock). */
export const baseCookieOptions = {
  httpOnly: true,
  secure: config.isProduction,
  // 'none' lets a separately hosted frontend send the cookie; it requires HTTPS.
  sameSite: config.isProduction ? 'none' : 'lax',
  path: '/',
};

export const SESSION_COOKIE = 'token';
export const UNLOCK_COOKIE = 'aura_unlock';
