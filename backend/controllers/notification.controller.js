import mongoose from 'mongoose';

import { Notification } from '../models/notification.model.js';
import { User } from '../models/user.model.js';
import { serializeNotification } from '../utils/notify.js';

const PAGE_SIZE = 20;

/** GET /api/v1/notifications?before=<id> — newest first, with follow-request status. */
export const getNotifications = async (req, res) => {
  const filter = { recipient: req.id };
  if (req.query.before && mongoose.isValidObjectId(req.query.before)) {
    const pivot = await Notification.findById(req.query.before).select('createdAt').lean();
    if (pivot) filter.createdAt = { $lt: pivot.createdAt };
  }

  const [docs, me, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .limit(PAGE_SIZE + 1)
      .populate({ path: 'actor', select: 'username profilePicture' })
      .populate({ path: 'post', select: 'image' })
      .lean(),
    User.findById(req.id).select('followRequests following').lean(),
    Notification.countDocuments({ recipient: req.id, read: false }),
  ]);

  const pending = new Set((me?.followRequests || []).map(String));
  const following = new Set((me?.following || []).map(String));

  const notifications = docs
    .slice(0, PAGE_SIZE)
    .filter((n) => n.actor) // actor deleted
    .map((n) => ({
      ...serializeNotification(n, n.actor),
      requestPending: n.type === 'follow_request' ? pending.has(String(n.actor._id)) : undefined,
      followingActor: following.has(String(n.actor._id)),
    }));

  return res
    .status(200)
    .json({ success: true, notifications, hasMore: docs.length > PAGE_SIZE, unreadCount });
};

/** GET /api/v1/notifications/unread-count */
export const getUnreadCount = async (req, res) => {
  const unreadCount = await Notification.countDocuments({ recipient: req.id, read: false });
  return res.status(200).json({ success: true, unreadCount });
};

/** POST /api/v1/notifications/read — marks all as read. */
export const markAllRead = async (req, res) => {
  await Notification.updateMany({ recipient: req.id, read: false }, { $set: { read: true } });
  return res.status(200).json({ success: true, unreadCount: 0 });
};
