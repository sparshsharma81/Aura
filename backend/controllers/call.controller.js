import config from '../config/env.js';

const PUBLIC_STUN = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

/** GET /api/v1/call/ice-servers — ICE configuration for RTCPeerConnection. */
export const getIceServers = (req, res) => {
  const iceServers = [{ urls: PUBLIC_STUN }];
  if (config.turn.urls.length > 0) {
    iceServers.push({
      urls: config.turn.urls,
      username: config.turn.username,
      credential: config.turn.credential,
    });
  }
  res.set('Cache-Control', 'private, max-age=300');
  return res.status(200).json({ success: true, iceServers });
};
