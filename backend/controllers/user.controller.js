import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

import config from '../config/env.js';
import { Comment } from '../models/comment.model.js';
import { Conversation } from '../models/conversation.model.js';
import { Message } from '../models/message.model.js';
import { Notification } from '../models/notification.model.js';
import { Post } from '../models/post.model.js';
import { Story } from '../models/story.model.js';
import { User } from '../models/user.model.js';
import { uploadImage } from '../utils/cloudinary.js';
import { ACCESS_ERRORS, checkRotatingCode, sendAccessError } from '../utils/accessCode.js';
import { baseCookieOptions, UNLOCK_COOKIE } from '../utils/cookies.js';
import { escapeRegExp } from '../utils/moderation.js';
import { notify, unnotify } from '../utils/notify.js';
import { currentTotp, generateTotpSecret } from '../utils/totp.js';

const PUBLIC_USER_FIELDS = '-password -email -followRequests';
const MIN_PASSWORD_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const authCookieOptions = baseCookieOptions;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** POST /api/v1/user/register */
export const register = async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return res.status(400).json({ success: false, message: 'Username, email and password are required' });
  }
  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({
      success: false,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    });
  }

  const existingUser = await User.findOne({ $or: [{ email }, { username }] }).select('email');
  if (existingUser) {
    const field = existingUser.email === email ? 'email' : 'username';
    return res.status(409).json({ success: false, message: `An account with that ${field} already exists` });
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  await User.create({ username, email, password: hashedPassword });

  return res.status(201).json({ success: true, message: 'Account created successfully' });
};

/** POST /api/v1/user/login */
export const login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Email and password are required' });
  }

  const user = await User.findOne({ email });
  const isPasswordMatch = user ? await bcrypt.compare(password, user.password) : false;
  if (!isPasswordMatch) {
    return res.status(401).json({ success: false, message: 'Incorrect email or password' });
  }

  const token = jwt.sign({ userId: user._id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });

  const safeUser = {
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
  };

  return res
    .cookie('token', token, { ...authCookieOptions, maxAge: ONE_DAY_MS })
    .json({ success: true, message: `Welcome back, ${user.username}`, user: safeUser });
};

/** GET /api/v1/user/logout */
export const logout = (req, res) =>
  res
    .clearCookie('token', authCookieOptions)
    .clearCookie(UNLOCK_COOKIE, authCookieOptions)
    .json({ success: true, message: 'Logged out successfully' });

const populatedPostFields = {
  options: { sort: { createdAt: -1 } },
  select: 'image media caption likes comments author createdAt',
  populate: [
    { path: 'author', select: 'username profilePicture' },
    { path: 'comments', populate: { path: 'author', select: 'username profilePicture' } },
  ],
};

const includesId = (list = [], id) => list.some((value) => String(value) === String(id));

/** Makes `followerId` follow `targetId` (and clears any pending request). */
const establishFollow = (followerId, targetId) =>
  Promise.all([
    User.updateOne({ _id: followerId }, { $addToSet: { following: targetId } }),
    User.updateOne(
      { _id: targetId },
      { $addToSet: { followers: followerId }, $pull: { followRequests: followerId } },
    ),
  ]);

/** Returns the user's follow-code secret, creating one if needed. */
const ensureFollowCodeSecret = async (userId) => {
  const user = await User.findById(userId).select('+followCodeSecret').lean();
  if (!user) return null;
  if (user.followCodeSecret) return user.followCodeSecret;
  const secret = generateTotpSecret();
  await User.updateOne({ _id: userId }, { $set: { followCodeSecret: secret } });
  return secret;
};

/**
 * GET /api/v1/user/:id/profile
 * Private accounts: non-followers get the header (name, photo, counts) but no posts.
 */
export const getProfile = async (req, res) => {
  const isOwnProfile = req.params.id === req.id;
  const base = await User.findById(req.params.id).select('isPrivate followers followRequests posts').lean();
  if (!base) return res.status(404).json({ success: false, message: 'User not found' });

  const locked = base.isPrivate && !isOwnProfile && !includesId(base.followers, req.id);

  let query = User.findById(req.params.id).select(
    isOwnProfile ? '-password -followRequests' : PUBLIC_USER_FIELDS,
  );
  if (!locked) query = query.populate({ path: 'posts', ...populatedPostFields });
  if (isOwnProfile) query = query.populate({ path: 'bookmarks', ...populatedPostFields });
  const user = (await query).toObject();

  // Accounts created before a field existed don't have it in the database (lean() skips schema defaults).
  user.postsCount = base.posts?.length || 0;
  if (locked) user.posts = [];
  if (!isOwnProfile) user.bookmarks = []; // saved posts are private, like on Instagram
  user.isLocked = locked;
  user.requested = includesId(base.followRequests, req.id);
  if (isOwnProfile) user.followRequestsCount = base.followRequests?.length || 0;

  return res.status(200).json({ success: true, message: 'User profile fetched successfully', user });
};

/** GET /api/v1/user/by-username/:username — resolves @mentions to a profile id. */
export const getUserByUsername = async (req, res) => {
  const username = String(req.params.username || '').replace(/^@/, '');
  const user = await User.findOne({ username: new RegExp(`^${escapeRegExp(username)}$`, 'i') })
    .select('username profilePicture')
    .lean();
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });
  return res.status(200).json({ success: true, user });
};

/** POST /api/v1/user/profile/edit (multipart, optional `profilePhoto`) */
export const editProfile = async (req, res) => {
  const { bio, gender, isPrivate } = req.body;

  const user = await User.findById(req.id).select('-password');
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });

  const wasPrivate = user.isPrivate;
  if (typeof bio === 'string') user.bio = bio.trim();
  if (gender === 'male' || gender === 'female') user.gender = gender;
  if (typeof isPrivate !== 'undefined') user.isPrivate = isPrivate === 'true' || isPrivate === true;
  if (req.file) {
    user.profilePicture = await uploadImage(req.file.buffer, { size: 400, folder: 'aura/avatars' });
  }

  // Going public accepts every pending follow request (like Instagram).
  const pending = !user.isPrivate && wasPrivate ? [...user.followRequests] : [];
  await user.save();

  if (pending.length) {
    await Promise.all(pending.map((requesterId) => establishFollow(requesterId, user._id)));
    await unnotify({ recipient: user._id, type: 'follow_request' });
    await Promise.all(
      pending.map((requesterId) =>
        notify({ recipient: requesterId, actor: user._id, type: 'follow_accepted' }),
      ),
    );
  }
  if (user.isPrivate) await ensureFollowCodeSecret(user._id);

  const fresh = await User.findById(req.id).select('-password -followRequests');
  return res.status(200).json({ success: true, message: 'Profile updated successfully', user: fresh });
};

/** GET /api/v1/user/suggested */
export const getSuggestedUsers = async (req, res) => {
  const users = await User.find({ _id: { $ne: req.id } })
    .select(PUBLIC_USER_FIELDS)
    .limit(15);

  return res.status(200).json({ success: true, message: 'Suggested users fetched successfully', users });
};

/** GET /api/v1/user/search?query=... (an empty query lists users alphabetically) */
export const searchUsers = async (req, res) => {
  const query = String(req.query.query || '')
    .trim()
    .slice(0, 50);

  const filter = { _id: { $ne: req.id } };
  if (query) filter.username = { $regex: escapeRegExp(query), $options: 'i' };

  // ?limit=N (max 200) lets the chat page list everyone; the search box keeps the default of 20.
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 200);
  const users = await User.find(filter).select(PUBLIC_USER_FIELDS).sort({ username: 1 }).limit(limit);

  return res.status(200).json({
    success: true,
    message: 'Search results fetched successfully',
    users,
    totalResults: users.length,
  });
};

/** Followers/following lists of a private account are only visible to its followers. */
const listConnections = (field) => async (req, res) => {
  const owner = await User.findById(req.params.id).select('isPrivate followers').lean();
  if (!owner) return res.status(404).json({ success: false, message: 'User not found' });

  const isOwner = req.params.id === req.id;
  if (owner.isPrivate && !isOwner && !includesId(owner.followers, req.id)) {
    return res.status(403).json({ success: false, message: 'This account is private' });
  }

  const user = await User.findById(req.params.id)
    .select(field)
    .populate({ path: field, select: 'username profilePicture bio' })
    .lean();
  return res.status(200).json({
    success: true,
    message: `${field} fetched successfully`,
    [field]: (user[field] || []).filter(Boolean),
  });
};

/** GET /api/v1/user/:id/followers */
export const seeFollowers = listConnections('followers');
/** GET /api/v1/user/:id/following */
export const seeFollowing = listConnections('following');

/**
 * POST /api/v1/user/followorunfollow/:id — body: { code? }
 *  - following  -> unfollow
 *  - public     -> follow
 *  - private    -> with the owner's current follow code: follow immediately;
 *                  without a code: send a follow request (or cancel a pending one)
 */
export const followOrUnfollowUser = async (req, res) => {
  const me = req.id;
  const targetId = req.params.id;

  if (me === targetId) return res.status(400).json({ success: false, message: 'You cannot follow yourself' });

  const [currentUser, target] = await Promise.all([
    User.findById(me).select('following').lean(),
    User.findById(targetId).select('username isPrivate followRequests +followCodeSecret').lean(),
  ]);
  if (!currentUser || !target) return res.status(404).json({ success: false, message: 'User not found' });

  if (includesId(currentUser.following, targetId)) {
    await Promise.all([
      User.updateOne({ _id: me }, { $pull: { following: targetId } }),
      User.updateOne({ _id: targetId }, { $pull: { followers: me } }),
      unnotify({ recipient: targetId, actor: me, type: 'follow' }),
    ]);
    return res.status(200).json({ success: true, type: 'unfollowed', message: 'Unfollowed successfully' });
  }

  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  if (target.isPrivate && !code) {
    if (includesId(target.followRequests, me)) {
      await User.updateOne({ _id: targetId }, { $pull: { followRequests: me } });
      await unnotify({ recipient: targetId, actor: me, type: 'follow_request' });
      return res
        .status(200)
        .json({ success: true, type: 'request_cancelled', message: 'Follow request cancelled' });
    }
    await User.updateOne({ _id: targetId }, { $addToSet: { followRequests: me } });
    await notify({ recipient: targetId, actor: me, type: 'follow_request' });
    return res.status(200).json({ success: true, type: 'requested', message: 'Follow request sent' });
  }

  if (target.isPrivate) {
    if (!target.followCodeSecret) {
      return res.status(403).json({
        success: false,
        code: ACCESS_ERRORS.NOT_CONFIGURED,
        message: `@${target.username} hasn't set up a follow code yet. Send a follow request instead.`,
      });
    }
    const result = checkRotatingCode(me, `follow:${targetId}`, target.followCodeSecret, code);
    if (!result.ok) return sendAccessError(res, result);
  }

  await establishFollow(me, targetId);
  await unnotify({ recipient: targetId, actor: me, type: 'follow_request' });
  await notify({ recipient: targetId, actor: me, type: 'follow', text: code ? 'with your follow code' : '' });

  return res.status(200).json({ success: true, type: 'followed', message: 'Followed successfully' });
};

/** GET /api/v1/user/follow-requests — people waiting for your approval. */
export const getFollowRequests = async (req, res) => {
  const user = await User.findById(req.id)
    .select('followRequests')
    .populate({ path: 'followRequests', select: 'username profilePicture bio' })
    .lean();
  return res.status(200).json({ success: true, requests: (user?.followRequests || []).filter(Boolean) });
};

/** POST /api/v1/user/follow-requests/:id/approve */
export const approveFollowRequest = async (req, res) => {
  const requesterId = req.params.id;
  const owner = await User.findById(req.id).select('followRequests').lean();
  if (!includesId(owner?.followRequests, requesterId)) {
    return res.status(404).json({ success: false, message: 'No pending request from this user' });
  }
  await establishFollow(requesterId, req.id);
  await unnotify({ recipient: req.id, actor: requesterId, type: 'follow_request' });
  await notify({ recipient: requesterId, actor: req.id, type: 'follow_accepted' });
  return res.status(200).json({ success: true, message: 'Follow request approved' });
};

/** POST /api/v1/user/follow-requests/:id/decline */
export const declineFollowRequest = async (req, res) => {
  const requesterId = req.params.id;
  const { modifiedCount } = await User.updateOne({ _id: req.id }, { $pull: { followRequests: requesterId } });
  await unnotify({ recipient: req.id, actor: requesterId, type: 'follow_request' });
  if (!modifiedCount)
    return res.status(404).json({ success: false, message: 'No pending request from this user' });
  return res.status(200).json({ success: true, message: 'Follow request declined' });
};

/** GET /api/v1/user/me/follow-code — your live follow code (only you can see it). */
export const getMyFollowCode = async (req, res) => {
  const secret = await ensureFollowCodeSecret(req.id);
  if (!secret) return res.status(404).json({ success: false, message: 'User not found' });
  return res.status(200).json({ success: true, ...currentTotp(secret) });
};

/** POST /api/v1/user/me/follow-code/reset — invalidates codes you already shared. */
export const resetMyFollowCode = async (req, res) => {
  const secret = generateTotpSecret();
  await User.updateOne({ _id: req.id }, { $set: { followCodeSecret: secret } });
  return res.status(200).json({ success: true, message: 'Follow code reset', ...currentTotp(secret) });
};

/**
 * DELETE /api/v1/user/remove/:id — admin only.
 * Removes a user and every piece of data that references them, atomically.
 * Requires MongoDB running as a replica set (MongoDB Atlas is).
 */
export const removeUser = async (req, res) => {
  const userIdToRemove = req.params.id;

  if (!config.adminUserId || req.id !== config.adminUserId) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  if (userIdToRemove === config.adminUserId) {
    return res.status(400).json({ success: false, message: 'The admin account cannot be removed' });
  }

  const session = await mongoose.startSession();
  try {
    let found = true;

    await session.withTransaction(async () => {
      const user = await User.findById(userIdToRemove).session(session);
      if (!user) {
        found = false;
        return;
      }

      const postIds = await Post.find({ author: userIdToRemove }).distinct('_id').session(session);
      const commentIds = await Comment.find({ author: userIdToRemove }).distinct('_id').session(session);

      // Operations inside a transaction must run sequentially.
      await Comment.deleteMany(
        { $or: [{ author: userIdToRemove }, { post: { $in: postIds } }] },
        { session },
      );
      await Post.deleteMany({ author: userIdToRemove }, { session });
      await Post.updateMany(
        {},
        { $pull: { likes: userIdToRemove, comments: { $in: commentIds } } },
        { session },
      );
      await User.updateMany(
        {},
        {
          $pull: {
            followers: userIdToRemove,
            following: userIdToRemove,
            followRequests: userIdToRemove,
            bookmarks: { $in: postIds },
          },
        },
        { session },
      );
      await Story.deleteMany({ author: userIdToRemove }, { session });
      await Notification.deleteMany(
        { $or: [{ recipient: userIdToRemove }, { actor: userIdToRemove }] },
        { session },
      );
      await Story.updateMany({}, { $pull: { viewers: { user: userIdToRemove } } }, { session });
      await Conversation.deleteMany({ participants: userIdToRemove }, { session });
      await Message.deleteMany(
        { $or: [{ senderId: userIdToRemove }, { receiverId: userIdToRemove }] },
        { session },
      );
      await User.deleteOne({ _id: userIdToRemove }, { session });
    });

    if (!found) return res.status(404).json({ success: false, message: 'User not found' });

    return res
      .status(200)
      .json({ success: true, message: 'User and all associated data removed successfully' });
  } finally {
    await session.endSession();
  }
};
