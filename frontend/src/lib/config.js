/**
 * Runtime configuration for the frontend (values come from Vite env vars).
 *
 * VITE_API_URL – Base URL of the backend. Leave empty in production when the
 *                backend serves this build (same origin). Defaults to
 *                http://localhost:5000 while running `npm run dev`.
 * VITE_ADMIN_USER_ID – User id that sees moderation controls (must match the
 *                backend's ADMIN_USER_ID; the backend enforces it).
 */
const env = import.meta.env;

export const API_URL = (env.VITE_API_URL || env.VITE_URL || (env.DEV ? 'http://localhost:5000' : '')).replace(
  /\/$/,
  '',
);

export const ADMIN_USER_ID = env.VITE_ADMIN_USER_ID || env.VITE_SPECIAL_USER_ID || '';
