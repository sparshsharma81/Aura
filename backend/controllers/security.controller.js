import jwt from 'jsonwebtoken';

import config from '../config/env.js';
import { checkRotatingCode, exploreSecret, sendAccessError } from '../utils/accessCode.js';
import { baseCookieOptions, UNLOCK_COOKIE } from '../utils/cookies.js';
import { currentTotp } from '../utils/totp.js';

/** Areas that can be unlocked with the security code. */
export const UNLOCK_SCOPES = ['explore'];
export const UNLOCK_DURATION_MS = 15 * 60 * 1000;

/** POST /api/v1/security/verify — body: { code, scope } */
export const verifySecurityCode = (req, res) => {
  const scope = req.body?.scope || 'explore';
  if (!UNLOCK_SCOPES.includes(scope)) {
    return res.status(400).json({ success: false, message: 'Unknown scope' });
  }

  const result = checkRotatingCode(req.id, scope, exploreSecret(), req.body?.code);
  if (!result.ok) return sendAccessError(res, result);

  const token = jwt.sign({ userId: req.id, scope }, config.jwtSecret, {
    expiresIn: Math.floor(UNLOCK_DURATION_MS / 1000),
  });

  return res.cookie(UNLOCK_COOKIE, token, { ...baseCookieOptions, maxAge: UNLOCK_DURATION_MS }).json({
    success: true,
    message: 'Unlocked',
    expiresAt: new Date(Date.now() + UNLOCK_DURATION_MS).toISOString(),
  });
};

/** POST /api/v1/security/lock — forget the unlock (e.g. when leaving Explore). */
export const lockSecurity = (req, res) =>
  res.clearCookie(UNLOCK_COOKIE, baseCookieOptions).json({ success: true, message: 'Locked' });

/** GET /api/v1/security/explore-code — admin only: the live Explore code to share. */
export const getExploreCode = (req, res) => {
  if (!config.adminUserId || req.id !== config.adminUserId) {
    return res.status(403).json({ success: false, message: 'Only the admin can see the Explore code' });
  }
  const secret = exploreSecret();
  if (!secret) return res.status(503).json({ success: false, message: 'ACCESS_CODE is not configured' });
  return res.status(200).json({ success: true, ...currentTotp(secret) });
};
