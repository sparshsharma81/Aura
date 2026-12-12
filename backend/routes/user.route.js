import express from 'express';

import {
  authenticationOptions,
  listPasskeys,
  registrationOptions,
  removePasskey,
  verifyAuthentication,
  verifyRegistration,
} from '../controllers/passkey.controller.js';
import {
  approveFollowRequest,
  declineFollowRequest,
  editProfile,
  followOrUnfollowUser,
  getFollowRequests,
  getMyFollowCode,
  getProfile,
  getSuggestedUsers,
  getUserByUsername,
  getUserPosts,
  login,
  logout,
  register,
  removeMyFollowCode,
  removeUser,
  searchUsers,
  seeFollowers,
  seeFollowing,
  setMyFollowCode,
} from '../controllers/user.controller.js';
import isAuthenticated from '../middlewares/isAuthenticated.js';
import upload from '../middlewares/multer.js';
import { authLimiter, loginAccountLimiter } from '../middlewares/rateLimit.js';
import validate from '../middlewares/validate.js';
import validateObjectId from '../middlewares/validateObjectId.js';
import {
  editProfileSchema,
  followCodeSchema,
  followSchema,
  loginSchema,
  passkeyLoginSchema,
  passkeyRegisterSchema,
  registerSchema,
} from '../validation/schemas.js';

const router = express.Router();

// Public
router.post('/register', authLimiter, validate({ body: registerSchema }), register);
router.post('/login', authLimiter, validate({ body: loginSchema }), loginAccountLimiter, login);
router.get('/logout', logout);
router.post('/passkeys/login/options', authLimiter, authenticationOptions);
router.post(
  '/passkeys/login/verify',
  authLimiter,
  validate({ body: passkeyLoginSchema }),
  verifyAuthentication,
);

// Authenticated
router.use(isAuthenticated);

router.get('/passkeys', listPasskeys);
router.post('/passkeys/register/options', registrationOptions);
router.post('/passkeys/register/verify', validate({ body: passkeyRegisterSchema }), verifyRegistration);
router.delete('/passkeys/:id', validateObjectId, removePasskey);

router.get('/suggested', getSuggestedUsers);
router.get('/search', searchUsers);
router.get('/by-username/:username', getUserByUsername);
router.post(
  '/profile/edit',
  upload.single('profilePhoto'),
  validate({ body: editProfileSchema }),
  editProfile,
);

router.get('/me/follow-code', getMyFollowCode);
router.put('/me/follow-code', validate({ body: followCodeSchema }), setMyFollowCode);
router.delete('/me/follow-code', removeMyFollowCode);
router.get('/follow-requests', getFollowRequests);
router.post('/follow-requests/:id/approve', validateObjectId, approveFollowRequest);
router.post('/follow-requests/:id/decline', validateObjectId, declineFollowRequest);

router.get('/:id/profile', validateObjectId, getProfile);
router.get('/:id/posts', validateObjectId, getUserPosts);
router.get('/:id/followers', validateObjectId, seeFollowers);
router.get('/:id/following', validateObjectId, seeFollowing);
router.post(
  '/followorunfollow/:id',
  validateObjectId,
  validate({ body: followSchema }),
  followOrUnfollowUser,
);
router.delete('/remove/:id', validateObjectId, removeUser);

export default router;
