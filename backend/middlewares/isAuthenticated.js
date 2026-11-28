import jwt from 'jsonwebtoken';
import config from '../config/env.js';

/**
 * Verifies the JWT stored in the `token` cookie and exposes the user id as
 * `req.id`. Responds with 401 when the token is missing, invalid or expired.
 */
const isAuthenticated = (req, res, next) => {
  const token = req.cookies?.token;

  if (!token) {
    return res.status(401).json({ success: false, message: 'User not authenticated' });
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    req.id = decoded.userId;
    return next();
  } catch {
    return res
      .status(401)
      .json({ success: false, message: 'Session expired or invalid. Please log in again.' });
  }
};

export default isAuthenticated;
