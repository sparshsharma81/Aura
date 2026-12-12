import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';

// Load .env no matter which folder the server is started from
// (repo root, backend/, or anywhere else). Real environment variables,
// e.g. those set on Render, always take precedence over the file.
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envCandidates = [
  path.resolve(backendDir, '..', '.env'), // repository root (recommended)
  path.resolve(backendDir, '.env'), // backend/.env
  path.resolve(process.cwd(), '.env'), // current working directory
];
const envFile = envCandidates.find((file) => fs.existsSync(file));
if (envFile) dotenv.config({ path: envFile, quiet: true });

/**
 * Reads the first defined variable from a list of names.
 * Legacy names are kept so existing deployments keep working after renames.
 */
const read = (...names) => names.map((name) => process.env[name]).find(Boolean);

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const config = Object.freeze({
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT) || 5000,
  mongoUrl: read('MONGO_URL', 'MONGO_URI'),
  // Optional. Without it (or while it is down) the app runs without caching and with per-process rate limits.
  redisUrl: process.env.REDIS_URL || null,
  jwtSecret: read('JWT_SECRET', 'SECRET_KEY'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  adminUserId: read('ADMIN_USER_ID', 'SPECIAL_USER_ID') || null,
  // Benchmarks only: lets load tests run without hitting the per-IP limits. Ignored in production.
  rateLimitDisabled: !isProduction && process.env.RATE_LIMIT_DISABLED === 'true',
  // Security code for the Explore page and following private accounts.
  accessCode: process.env.ACCESS_CODE?.trim() || null,
  // WebRTC ICE servers for calls. STUN is free/public; TURN (optional) relays media
  // for users behind strict NATs/firewalls, e.g. from metered.ca, Twilio or coturn.
  turn: {
    urls: (process.env.TURN_URLS || '')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean),
    username: process.env.TURN_USERNAME || '',
    credential: process.env.TURN_CREDENTIAL || '',
    // Managed TURN providers that issue short-lived credentials (recommended; both have free tiers).
    meteredDomain: process.env.METERED_DOMAIN || '', // e.g. "yourapp.metered.live"
    meteredApiKey: process.env.METERED_API_KEY || '',
    cloudflareKeyId: process.env.CLOUDFLARE_TURN_KEY_ID || '',
    cloudflareApiToken: process.env.CLOUDFLARE_TURN_API_TOKEN || '',
    // Debug/testing: force every call through TURN (proves the relay works).
    forceRelay: process.env.CALL_FORCE_RELAY === 'true',
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
  // Passkeys (fingerprint / Face ID login). The relying-party id must be the site's domain
  // (e.g. "aura.example.com"); when unset it is taken from the request's Origin, which must be
  // an allowed origin (CLIENT_URLS / WEBAUTHN_ORIGINS).
  webauthn: {
    rpName: process.env.WEBAUTHN_RP_NAME || 'Aura',
    rpId: process.env.WEBAUTHN_RP_ID || null,
    extraOrigins: (process.env.WEBAUTHN_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  },
  // Origins allowed to call the API / open a socket. The production frontend is
  // served by this same server, so cross-origin access is only needed in dev or
  // when the frontend is hosted separately.
  corsOrigins: [
    ...(read('CLIENT_URLS', 'URL') || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    process.env.RENDER_EXTERNAL_URL,
    ...(isProduction ? [] : ['http://localhost:5173', 'http://localhost:5000']),
  ].filter(Boolean),
});

const required = {
  MONGO_URL: config.mongoUrl,
  'JWT_SECRET (or SECRET_KEY)': config.jwtSecret,
  CLOUDINARY_CLOUD_NAME: config.cloudinary.cloudName,
  CLOUDINARY_API_KEY: config.cloudinary.apiKey,
  CLOUDINARY_API_SECRET: config.cloudinary.apiSecret,
};

const missing = Object.entries(required)
  .filter(([, value]) => !value)
  .map(([name]) => name);

if (missing.length > 0) {
  console.error(`[config] Missing required environment variables: ${missing.join(', ')}`);
  console.error(
    envFile
      ? `[config] Loaded ${envFile}, but it does not define the variables above.`
      : `[config] No .env file found. Looked in:\n${envCandidates.map((file) => `           - ${file}`).join('\n')}`,
  );
  console.error('[config] Copy .env.example to .env in the project root and fill in the values.');
  process.exit(1);
}

if (config.jwtSecret.length < 32) {
  console.warn(
    '[config] JWT_SECRET is shorter than 32 characters; use a long random value (see .env.example).',
  );
}

if (!config.accessCode) {
  console.warn(
    '[config] ACCESS_CODE is not set: the Explore page and following private accounts are disabled.',
  );
}

export default config;
