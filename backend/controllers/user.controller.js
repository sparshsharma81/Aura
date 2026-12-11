import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

import config from '../config/env.js';
import { Comment } from '../models/comment.model.js';
import { Conversation } from '../models/conversation.model.js';
import { Message } from '../models/message.model.js';
import { Notification } from '../models/notification.model.js';
import { Post } from '../models/post.model.js';
import { Report } from '../models/report.model.js';
import { Story } from '../models/story.model.js';
import { User } from '../models/user.model.js';
import { uploadImage } from '../utils/cloudinary.js';
import { ACCESS_ERRORS, checkCode, normalizeCode, sendAccessError } from '../utils/accessCode.js';
import { baseCookieOptions, UNLOCK_COOKIE } from '../utils/cookies.js';
import { getRelationshipFilters, isBlockedBetween } from '../utils/blocking.js';
import { cachedWithStatus, invalidate, purgeCache, TTL } from '../utils/cache.js';
import { escapeRegExp } from '../utils/moderation.js';
import { notify, unnotify } from '../utils/notify.js';
import { NEWEST_FIRST } from '../utils/pagination.js';
import { findPostPage, findPosts } from '../utils/postQueries.js';

const PUBLIC_USER_FIELDS = '-password -email -followRequests -blocked -muted';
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
  const { email, password } = req.body ?? {};

  // Only plain strings may reach the query: an object such as { "$gt": "" } would be read by
  // MongoDB as an operator and match an arbitrary account.
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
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

/** Profile grids load this many posts at a time (a multiple of the 3-column grid). */
const PROFILE_PAGE_SIZE = 24;

const includesId = (list = [], id) => list.some((value) => String(value) === String(id));

/** Makes `followerId` follow `targetId` (and clears any pending request). */
const establishFollow = async (followerId, targetId) => {
  await Promise.all([
    User.updateOne({ _id: followerId }, { $addToSet: { following: targetId } }),
    User.updateOne(
      { _id: targetId },
      { $addToSet: { followers: followerId }, $pull: { followRequests: followerId } },
    ),
  ]);
  await Promise.all([invalidate.users(followerId, targetId), invalidate.feeds()]);
};

/** Follow codes are numbers the owner chooses (4–8 digits). */
const FOLLOW_CODE_PATTERN = /^\d{4,8}$/;

/**
 * GET /api/v1/user/:id/profile
 * Private accounts: non-followers get the header (name, photo, counts) but no posts.
 */
export const getProfile = async (req, res) => {
  const profileId = req.params.id;
  if (profileId === req.id) {
    const user = await loadOwnProfile(req.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    return res.status(200).json({ success: true, message: 'User profile fetched successfully', user });
  }

  const { value: snapshot, hit } = await cachedWithStatus(`profile:${profileId}`, TTL.profile, () =>
    loadProfileSnapshot(profileId),
  );
  if (!snapshot) return res.status(404).json({ success: false, message: 'User not found' });

  // Blocked by them: the profile simply isn't available (like Instagram).
  if (snapshot.blocked.includes(String(req.id))) {
    return res.status(404).json({ success: false, message: "Sorry, this page isn't available." });
  }
  const { blockedByMe, muted } = await getRelationshipFilters(req.id);
  res.set('X-Cache', hit ? 'HIT' : 'MISS');
  // Blocked by you: show only the header with an Unblock option.
  if (blockedByMe.has(profileId)) {
    const { _id, username, profilePicture } = snapshot.user;
    return res.status(200).json({
      success: true,
      user: {
        _id,
        username,
        profilePicture,
        posts: [],
        bookmarks: [],
        followers: [],
        following: [],
        postsCount: 0,
        isLocked: true,
        blockedByMe: true,
      },
    });
  }

  const locked = snapshot.isPrivate && !snapshot.followers.includes(String(req.id));
  const page = locked ? null : snapshot.postPage;
  const user = {
    ...snapshot.user,
    postsCount: snapshot.postsCount,
    // First page of the grid; the rest comes from GET /user/:id/posts?cursor=<postsCursor>.
    posts: page?.posts || [],
    postsHasMore: Boolean(page?.hasMore),
    postsCursor: page?.nextCursor || null,
    bookmarks: [], // saved posts are private, like on Instagram
    isLocked: locked,
    mutedByMe: muted.has(profileId),
    requested: snapshot.followRequests.includes(String(req.id)),
  };
  return res.status(200).json({ success: true, message: 'User profile fetched successfully', user });
};

/**
 * Everything about a profile that does not depend on who is looking; cached as profile:<id> and
 * invalidated by invalidate.users() / invalidate.post(). Viewer-specific fields are derived per request.
 */
const loadProfileSnapshot = async (userId) => {
  const base = await User.findById(userId).select('isPrivate followers followRequests posts blocked').lean();
  if (!base) return null;
  const [doc, postPage] = await Promise.all([
    User.findById(userId).select(`${PUBLIC_USER_FIELDS} -posts -bookmarks`),
    findPostPage({ author: userId }, { limit: PROFILE_PAGE_SIZE }),
  ]);
  if (!doc) return null;
  return {
    // toObject() applies schema defaults that older accounts may lack in the database.
    user: doc.toObject(),
    isPrivate: Boolean(base.isPrivate),
    followers: (base.followers || []).map(String),
    followRequests: (base.followRequests || []).map(String),
    blocked: (base.blocked || []).map(String),
    postsCount: base.posts?.length || 0,
    postPage,
  };
};

/** Your own profile: private fields and saved posts included, never cached. */
const loadOwnProfile = async (userId) => {
  const [doc, base, postPage, bookmarks] = await Promise.all([
    User.findById(userId).select('-password -followRequests -blocked -muted -posts -bookmarks'),
    User.findById(userId).select('followRequests posts').lean(),
    findPostPage({ author: userId }, { limit: PROFILE_PAGE_SIZE }),
    findBookmarkedPosts(userId),
  ]);
  if (!doc || !base) return null;
  return {
    ...doc.toObject(),
    postsCount: base.posts?.length || 0,
    posts: postPage.posts,
    postsHasMore: postPage.hasMore,
    postsCursor: postPage.nextCursor,
    bookmarks,
    isLocked: false,
    mutedByMe: false,
    requested: false,
    followRequestsCount: base.followRequests?.length || 0,
  };
};

/** The viewer's saved posts, newest first (comments are not embedded, see POST_PROJECTION). */
const findBookmarkedPosts = async (userId) => {
  const me = await User.findById(userId).select('bookmarks').lean();
  if (!me?.bookmarks?.length) return [];
  return findPosts({ _id: { $in: me.bookmarks } }).sort(NEWEST_FIRST);
};

/** GET /api/v1/user/:id/posts?cursor=&limit=24 — next pages of a profile grid. */
export const getUserPosts = async (req, res) => {
  const isOwnProfile = req.params.id === req.id;
  const owner = await User.findById(req.params.id).select('isPrivate followers').lean();
  if (!owner) return res.status(404).json({ success: false, message: 'User not found' });
  if (!isOwnProfile) {
    if (await isBlockedBetween(req.id, req.params.id)) {
      return res.status(404).json({ success: false, message: "Sorry, this page isn't available." });
    }
    if (owner.isPrivate && !includesId(owner.followers, req.id)) {
      return res.status(403).json({ success: false, message: 'This account is private' });
    }
  }
  const page = await findPostPage(
    { author: req.params.id },
    { cursor: req.query.cursor, limit: req.query.limit || PROFILE_PAGE_SIZE },
  );
  return res.status(200).json({ success: true, ...page });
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

  await invalidate.users(user._id);
  if (wasPrivate !== user.isPrivate) await invalidate.feeds();
  // Cached posts embed the author's avatar.
  if (req.file) await invalidate.posts(await Post.find({ author: user._id }).distinct('_id'));

  if (pending.length) {
    await Promise.all(pending.map((requesterId) => establishFollow(requesterId, user._id)));
    await unnotify({ recipient: user._id, type: 'follow_request' });
    await Promise.all(
      pending.map((requesterId) =>
        notify({ recipient: requesterId, actor: user._id, type: 'follow_accepted' }),
      ),
    );
  }

  const fresh = await User.findById(req.id).select('-password -followRequests');
  return res.status(200).json({ success: true, message: 'Profile updated successfully', user: fresh });
};

/** GET /api/v1/user/suggested */
export const getSuggestedUsers = async (req, res) => {
  const { hidden } = await getRelationshipFilters(req.id);
  const users = await User.find({ _id: { $ne: req.id, $nin: [...hidden] } })
    .select(PUBLIC_USER_FIELDS)
    .limit(15);

  return res.status(200).json({ success: true, message: 'Suggested users fetched successfully', users });
};

/** GET /api/v1/user/search?query=... (an empty query lists users alphabetically) */
export const searchUsers = async (req, res) => {
  const query = String(req.query.query || '')
    .trim()
    .slice(0, 50);

  // Hide people who blocked you; keep people YOU blocked (marked) so you can find and unblock them.
  const { blockedMe, blockedByMe } = await getRelationshipFilters(req.id);
  const filter = { _id: { $ne: req.id, $nin: [...blockedMe] } };
  if (query) filter.username = { $regex: escapeRegExp(query), $options: 'i' };

  // ?limit=N (max 200) lets the chat page list everyone; the search box keeps the default of 20.
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 200);
  const found = await User.find(filter).select(PUBLIC_USER_FIELDS).sort({ username: 1 }).limit(limit).lean();
  const users = found.map((u) => ({ ...u, blockedByMe: blockedByMe.has(String(u._id)) }));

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
  if (await isBlockedBetween(me, targetId)) {
    return res.status(403).json({ success: false, message: "You can't follow this account" });
  }

  const [currentUser, target] = await Promise.all([
    User.findById(me).select('following').lean(),
    User.findById(targetId).select('username isPrivate followRequests +followCodeHash').lean(),
  ]);
  if (!currentUser || !target) return res.status(404).json({ success: false, message: 'User not found' });

  if (includesId(currentUser.following, targetId)) {
    await Promise.all([
      User.updateOne({ _id: me }, { $pull: { following: targetId } }),
      User.updateOne({ _id: targetId }, { $pull: { followers: me } }),
      unnotify({ recipient: targetId, actor: me, type: 'follow' }),
    ]);
    await Promise.all([invalidate.users(me, targetId), invalidate.feeds()]);
    return res.status(200).json({ success: true, type: 'unfollowed', message: 'Unfollowed successfully' });
  }

  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

  if (target.isPrivate && !code) {
    if (includesId(target.followRequests, me)) {
      await User.updateOne({ _id: targetId }, { $pull: { followRequests: me } });
      await invalidate.users(targetId);
      await unnotify({ recipient: targetId, actor: me, type: 'follow_request' });
      return res
        .status(200)
        .json({ success: true, type: 'request_cancelled', message: 'Follow request cancelled' });
    }
    await User.updateOne({ _id: targetId }, { $addToSet: { followRequests: me } });
    await invalidate.users(targetId);
    await notify({ recipient: targetId, actor: me, type: 'follow_request' });
    return res.status(200).json({ success: true, type: 'requested', message: 'Follow request sent' });
  }

  if (target.isPrivate) {
    if (!target.followCodeHash) {
      return res.status(403).json({
        success: false,
        code: ACCESS_ERRORS.NOT_CONFIGURED,
        message: `@${target.username} hasn't set a follow code. Send a follow request instead.`,
      });
    }
    const result = await checkCode(me, `follow:${targetId}`, code, (value) =>
      bcrypt.compare(value, target.followCodeHash),
    );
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
  await invalidate.users(req.id);
  await unnotify({ recipient: req.id, actor: requesterId, type: 'follow_request' });
  if (!modifiedCount)
    return res.status(404).json({ success: false, message: 'No pending request from this user' });
  return res.status(200).json({ success: true, message: 'Follow request declined' });
};

/** GET /api/v1/user/me/follow-code — whether you have set a follow code (the code itself is never shown). */
export const getMyFollowCode = async (req, res) => {
  const me = await User.findById(req.id).select('+followCodeHash').lean();
  if (!me) return res.status(404).json({ success: false, message: 'User not found' });
  return res.status(200).json({ success: true, hasCode: Boolean(me.followCodeHash) });
};

/** PUT /api/v1/user/me/follow-code — body: { code } (4–8 digits). Replaces any previous code. */
export const setMyFollowCode = async (req, res) => {
  const code = normalizeCode(req.body?.code);
  if (!FOLLOW_CODE_PATTERN.test(code)) {
    return res.status(400).json({ success: false, message: 'Your follow code must be 4 to 8 digits.' });
  }
  const followCodeHash = await bcrypt.hash(code, 10);
  await User.updateOne({ _id: req.id }, { $set: { followCodeHash } });
  return res.status(200).json({ success: true, hasCode: true, message: 'Follow code saved' });
};

/** DELETE /api/v1/user/me/follow-code — turn following-by-code off (requests still work). */
export const removeMyFollowCode = async (req, res) => {
  await User.updateOne({ _id: req.id }, { $set: { followCodeHash: null } });
  return res.status(200).json({ success: true, hasCode: false, message: 'Follow code removed' });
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
      await User.updateMany({}, { $pull: { blocked: userIdToRemove, muted: userIdToRemove } }, { session });
      await Report.deleteMany(
        { $or: [{ reporter: userIdToRemove }, { targetUser: userIdToRemove }] },
        { session },
      );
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
    // The removal touched posts, profiles and relationships everywhere: drop the whole cache.
    await purgeCache();

    return res
      .status(200)
      .json({ success: true, message: 'User and all associated data removed successfully' });
  } finally {
    await session.endSession();
  }
};
