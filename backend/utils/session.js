import jwt from 'jsonwebtoken';

import config from '../config/env.js';
import { baseCookieOptions, SESSION_COOKIE } from './cookies.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The user fields sent to the client after a successful sign-in. */
export const toSafeUser = (user) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  profilePicture: user.profilePicture,
  bio: user.bio,
  gender: user.gender,
  isPrivate: user.isPrivate,
  followers: user.followers,
  following: user.following,
  posts: user.posts,
});

/** Sets the session cookie and responds with the signed-in user (shared by password and passkey login). */
export const startSession = (res, user) => {
  const token = jwt.sign({ userId: user._id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
  return res
    .cookie(SESSION_COOKIE, token, { ...baseCookieOptions, maxAge: ONE_DAY_MS })
    .json({ success: true, message: `Welcome back, ${user.username}`, user: toSafeUser(user) });
};
