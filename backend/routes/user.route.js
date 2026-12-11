import express from 'express';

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
import { authLimiter } from '../middlewares/rateLimit.js';
import validateObjectId from '../middlewares/validateObjectId.js';

const router = express.Router();

// Public
router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.get('/logout', logout);

// Authenticated
router.use(isAuthenticated);

router.get('/suggested', getSuggestedUsers);
router.get('/search', searchUsers);
router.get('/by-username/:username', getUserByUsername);
router.post('/profile/edit', upload.single('profilePhoto'), editProfile);

router.get('/me/follow-code', getMyFollowCode);
router.put('/me/follow-code', setMyFollowCode);
router.delete('/me/follow-code', removeMyFollowCode);
router.get('/follow-requests', getFollowRequests);
router.post('/follow-requests/:id/approve', validateObjectId, approveFollowRequest);
router.post('/follow-requests/:id/decline', validateObjectId, declineFollowRequest);

router.get('/:id/profile', validateObjectId, getProfile);
router.get('/:id/posts', validateObjectId, getUserPosts);
router.get('/:id/followers', validateObjectId, seeFollowers);
router.get('/:id/following', validateObjectId, seeFollowing);
router.post('/followorunfollow/:id', validateObjectId, followOrUnfollowUser);
router.delete('/remove/:id', validateObjectId, removeUser);

export default router;
