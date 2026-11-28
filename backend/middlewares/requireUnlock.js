import jwt from 'jsonwebtoken';

import config from '../config/env.js';
import { ACCESS_ERRORS, sendAccessError } from '../utils/accessCode.js';
import { UNLOCK_COOKIE } from '../utils/cookies.js';

/**
 * Allows the request only if the user unlocked the given area with the
 * security code recently (see POST /api/v1/security/verify).
 * Must run after isAuthenticated.
 */
const requireUnlock = (scope) => (req, res, next) => {
  const token = req.cookies?.[UNLOCK_COOKIE];
  try {
    const payload = token ? jwt.verify(token, config.jwtSecret) : null;
    if (payload?.userId === req.id && payload?.scope === scope) return next();
  } catch {
    // Expired or tampered token: fall through and ask for the code again.
  }
  return sendAccessError(res, {
    code: ACCESS_ERRORS.REQUIRED,
    message: 'Enter the security code to continue.',
  });
};

export default requireUnlock;
