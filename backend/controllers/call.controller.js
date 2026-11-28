import config from '../config/env.js';

/**
 * ICE servers for WebRTC calls.
 *
 *  - STUN (free, public) lets browsers find their public address. Enough on the same network.
 *  - TURN relays audio/video when a direct connection is impossible — which is common between
 *    different home/mobile networks (strict NAT). Without TURN those calls stay on "Connecting…".
 *
 * TURN sources, in order: Cloudflare Calls, Metered, then a static TURN_URLS server.
 * Provider credentials are short-lived and cached until shortly before they expire.
 */

const PUBLIC_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];
const CREDENTIAL_TTL_SECONDS = 24 * 60 * 60;

let cached = { servers: null, expiresAt: 0 };

const fetchJson = async (url, options) => {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
};

const cloudflareServers = async () => {
  const { cloudflareKeyId, cloudflareApiToken } = config.turn;
  const data = await fetchJson(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${cloudflareKeyId}/credentials/generate`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${cloudflareApiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: CREDENTIAL_TTL_SECONDS }),
    },
  );
  // Returns { iceServers: { urls, username, credential } } (object or array).
  return [].concat(data.iceServers || []);
};

const meteredServers = async () => {
  const { meteredDomain, meteredApiKey } = config.turn;
  const domain = meteredDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const data = await fetchJson(
    `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
  );
  return Array.isArray(data) ? data : [];
};

/** TURN servers from the configured provider (or [] when none is configured / it is down). */
const turnServers = async () => {
  if (cached.servers && Date.now() < cached.expiresAt) return cached.servers;
  const { urls, username, credential, cloudflareKeyId, cloudflareApiToken, meteredDomain, meteredApiKey } =
    config.turn;

  let servers = [];
  try {
    if (cloudflareKeyId && cloudflareApiToken) servers = await cloudflareServers();
    else if (meteredDomain && meteredApiKey) servers = await meteredServers();
  } catch (error) {
    console.error('[calls] Could not get TURN credentials from the provider:', error.message);
  }
  if (servers.length === 0 && urls.length > 0) servers = [{ urls, username, credential }];

  // Refresh provider credentials an hour before they expire; retry failures after a minute.
  cached = {
    servers,
    expiresAt: Date.now() + (servers.length ? (CREDENTIAL_TTL_SECONDS - 3600) * 1000 : 60000),
  };
  return servers;
};

/** GET /api/v1/call/ice-servers — ICE configuration for RTCPeerConnection. */
export const getIceServers = async (req, res) => {
  const turn = await turnServers();
  const iceServers = [{ urls: PUBLIC_STUN }, ...turn];
  res.set('Cache-Control', 'private, no-store');
  return res.status(200).json({
    success: true,
    iceServers,
    hasTurn: turn.length > 0,
    iceTransportPolicy: config.turn.forceRelay && turn.length > 0 ? 'relay' : 'all',
  });
};
