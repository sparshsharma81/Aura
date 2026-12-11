import mongoose from 'mongoose';

import config from '../config/env.js';
import { Comment } from '../models/comment.model.js';
import { Message } from '../models/message.model.js';
import { Notification } from '../models/notification.model.js';
import { Post } from '../models/post.model.js';
import { Report, REPORT_REASONS, REPORT_TARGETS } from '../models/report.model.js';
import { User } from '../models/user.model.js';
import { invalidate } from '../utils/cache.js';

const USER_FIELDS = 'username profilePicture';
const isAdmin = (userId) => Boolean(config.adminUserId) && String(userId) === config.adminUserId;
const includesId = (list = [], id) => list.some((value) => String(value) === String(id));

/** GET /api/v1/safety/me — what the current user may do (used to show admin tools). */
export const getMyRole = (req, res) => res.status(200).json({ success: true, isAdmin: isAdmin(req.id) });

/**
 * POST /api/v1/safety/block/:id — toggles blocking a user.
 * Blocking removes follows in both directions and pending follow requests.
 */
export const toggleBlock = async (req, res) => {
  const me = req.id;
  const targetId = req.params.id;
  if (me === targetId) return res.status(400).json({ success: false, message: "You can't block yourself" });
  if (isAdmin(targetId))
    return res.status(400).json({ success: false, message: "The admin account can't be blocked" });

  const [meDoc, target] = await Promise.all([
    User.findById(me).select('blocked').lean(),
    User.findById(targetId).select('username').lean(),
  ]);
  if (!meDoc || !target) return res.status(404).json({ success: false, message: 'User not found' });

  if (includesId(meDoc.blocked, targetId)) {
    await User.updateOne({ _id: me }, { $pull: { blocked: targetId } });
    await Promise.all([invalidate.users(me, targetId), invalidate.feeds()]);
    return res.status(200).json({ success: true, blocked: false, message: `Unblocked @${target.username}` });
  }

  await Promise.all([
    User.updateOne(
      { _id: me },
      {
        $addToSet: { blocked: targetId },
        $pull: { following: targetId, followers: targetId, followRequests: targetId, muted: targetId },
      },
    ),
    User.updateOne({ _id: targetId }, { $pull: { following: me, followers: me, followRequests: me } }),
    // Remove notifications between the two.
    Notification.deleteMany({
      $or: [
        { recipient: me, actor: targetId },
        { recipient: targetId, actor: me },
      ],
    }),
  ]);
  await Promise.all([invalidate.users(me, targetId), invalidate.feeds()]);
  return res.status(200).json({ success: true, blocked: true, message: `Blocked @${target.username}` });
};

/** POST /api/v1/safety/mute/:id — toggles muting (their posts/stories are hidden from your feed). */
export const toggleMute = async (req, res) => {
  const me = req.id;
  const targetId = req.params.id;
  if (me === targetId) return res.status(400).json({ success: false, message: "You can't mute yourself" });
  const [meDoc, target] = await Promise.all([
    User.findById(me).select('muted').lean(),
    User.findById(targetId).select('username').lean(),
  ]);
  if (!meDoc || !target) return res.status(404).json({ success: false, message: 'User not found' });

  const muted = includesId(meDoc.muted, targetId);
  await User.updateOne(
    { _id: me },
    muted ? { $pull: { muted: targetId } } : { $addToSet: { muted: targetId } },
  );
  await Promise.all([invalidate.users(me), invalidate.feeds()]);
  return res.status(200).json({
    success: true,
    muted: !muted,
    message: muted
      ? `Unmuted @${target.username}`
      : `Muted @${target.username}. Their posts won't appear in your feed.`,
  });
};

/** GET /api/v1/safety/blocked — accounts you blocked / muted. */
export const getBlockedAndMuted = async (req, res) => {
  const me = await User.findById(req.id)
    .select('blocked muted')
    .populate({ path: 'blocked', select: USER_FIELDS })
    .populate({ path: 'muted', select: USER_FIELDS })
    .lean();
  return res.status(200).json({
    success: true,
    blocked: (me?.blocked || []).filter(Boolean),
    muted: (me?.muted || []).filter(Boolean),
  });
};

/** Finds the reported item, who is responsible for it, and a snapshot of it. */
const resolveTarget = async (type, id) => {
  if (type === 'post') {
    const post = await Post.findById(id).select('author caption image').lean();
    return post && { owner: post.author, snapshot: { text: post.caption, image: post.image } };
  }
  if (type === 'comment') {
    const comment = await Comment.findById(id).select('author text').lean();
    return comment && { owner: comment.author, snapshot: { text: comment.text } };
  }
  if (type === 'message') {
    const message = await Message.findById(id).select('senderId receiverId message image').lean();
    return (
      message && {
        owner: message.senderId,
        receiver: message.receiverId,
        snapshot: { text: message.message, image: message.image },
      }
    );
  }
  const user = await User.findById(id).select('username bio profilePicture').lean();
  return (
    user && {
      owner: user._id,
      snapshot: { text: `@${user.username}${user.bio ? ` — ${user.bio}` : ''}`, image: user.profilePicture },
    }
  );
};

/** POST /api/v1/safety/reports — body: { targetType, targetId, reason, details? } */
export const createReport = async (req, res) => {
  const { targetType, targetId, reason } = req.body;
  const details = typeof req.body.details === 'string' ? req.body.details.trim().slice(0, 500) : '';

  if (!REPORT_TARGETS.includes(targetType) || !mongoose.isValidObjectId(targetId)) {
    return res.status(400).json({ success: false, message: 'Invalid report target' });
  }
  if (!REPORT_REASONS.includes(reason))
    return res.status(400).json({ success: false, message: 'Please choose a reason' });

  const target = await resolveTarget(targetType, targetId);
  if (!target) return res.status(404).json({ success: false, message: 'That content no longer exists' });
  if (String(target.owner) === req.id) {
    return res.status(400).json({ success: false, message: "You can't report your own content" });
  }
  // You can only report messages from your own conversations.
  if (targetType === 'message' && String(target.receiver) !== req.id) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }

  const already = await Report.exists({ reporter: req.id, targetType, targetId, status: 'open' });
  if (already) {
    return res
      .status(200)
      .json({ success: true, message: "Thanks — you've already reported this. We're reviewing it." });
  }

  await Report.create({
    reporter: req.id,
    targetType,
    targetId,
    targetUser: target.owner,
    snapshot: target.snapshot,
    reason,
    details,
  });
  return res
    .status(201)
    .json({ success: true, message: 'Thanks for letting us know. The report was sent to the admin.' });
};

/** GET /api/v1/safety/reports?status=open — admin only. */
export const listReports = async (req, res) => {
  if (!isAdmin(req.id)) return res.status(403).json({ success: false, message: 'Forbidden' });
  const status = ['open', 'resolved', 'dismissed'].includes(req.query.status) ? req.query.status : 'open';

  const [reports, openCount] = await Promise.all([
    Report.find({ status })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate({ path: 'reporter', select: USER_FIELDS })
      .populate({ path: 'targetUser', select: USER_FIELDS })
      .lean(),
    Report.countDocuments({ status: 'open' }),
  ]);

  // How many open reports each account has (helps spot repeat offenders).
  const counts = await Report.aggregate([
    { $match: { status: 'open' } },
    { $group: { _id: '$targetUser', count: { $sum: 1 } } },
  ]);
  const perUser = new Map(counts.map((c) => [String(c._id), c.count]));

  return res.status(200).json({
    success: true,
    openCount,
    reports: reports.map((r) => ({ ...r, reportsAgainstUser: perUser.get(String(r.targetUser?._id)) || 0 })),
  });
};

/**
 * POST /api/v1/safety/reports/:id/resolve — admin only.
 * body: { action: 'dismiss' | 'remove_content' }
 * Removing content also closes every other open report about the same item.
 */
export const resolveReport = async (req, res) => {
  if (!isAdmin(req.id)) return res.status(403).json({ success: false, message: 'Forbidden' });
  const { action } = req.body;
  if (!['dismiss', 'remove_content'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Unknown action' });
  }

  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  let resolution = 'Dismissed';
  if (action === 'remove_content') {
    const { targetType, targetId } = report;
    if (targetType === 'post') {
      const post = await Post.findById(targetId).select('author');
      if (post) {
        await Promise.all([
          Post.deleteOne({ _id: targetId }),
          Comment.deleteMany({ post: targetId }),
          Notification.deleteMany({ post: targetId }),
          User.updateOne({ _id: post.author }, { $pull: { posts: targetId } }),
          User.updateMany({ bookmarks: targetId }, { $pull: { bookmarks: targetId } }),
        ]);
        await Promise.all([invalidate.post(targetId, post.author), invalidate.feeds()]);
      }
      resolution = 'Post removed';
    } else if (targetType === 'comment') {
      const comment = await Comment.findById(targetId).select('post').lean();
      await Promise.all([
        Comment.deleteOne({ _id: targetId }),
        Post.updateMany({ comments: targetId }, { $pull: { comments: targetId } }),
      ]);
      if (comment) {
        const parent = await Post.findById(comment.post).select('author').lean();
        await invalidate.post(comment.post, parent?.author);
      }
      resolution = 'Comment removed';
    } else if (targetType === 'message') {
      await Message.updateOne(
        { _id: targetId },
        { $set: { message: 'This message was removed by a moderator.', image: '' } },
      );
      resolution = 'Message removed';
    } else {
      return res.status(400).json({
        success: false,
        message: 'To remove an account, open the profile and use "Remove" (admin).',
      });
    }
  }

  const closed = await Report.updateMany(
    action === 'remove_content'
      ? { targetType: report.targetType, targetId: report.targetId, status: 'open' }
      : { _id: report._id },
    {
      $set: {
        status: action === 'dismiss' ? 'dismissed' : 'resolved',
        resolution,
        resolvedBy: req.id,
        resolvedAt: new Date(),
      },
    },
  );
  return res.status(200).json({ success: true, message: resolution, closed: closed.modifiedCount });
};
