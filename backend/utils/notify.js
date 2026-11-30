import { Notification } from '../models/notification.model.js';
import { User } from '../models/user.model.js';
import { emitToUser } from '../socket/socket.js';

import { isBlockedBetween } from './blocking.js';

const ACTOR_FIELDS = 'username profilePicture';

const MESSAGES = {
  like: (name) => `${name} liked your post.`,
  comment: (name) => `${name} commented on your post.`,
  mention: (name) => `${name} mentioned you.`,
  follow: (name) => `${name} started following you.`,
  follow_request: (name) => `${name} requested to follow you.`,
  follow_accepted: (name) => `${name} accepted your follow request.`,
};

// One notification per (actor, post) for likes and per actor for follows/requests, instead of duplicates.
const DEDUPE_TYPES = new Set(['like', 'follow', 'follow_request', 'follow_accepted']);

/** Shape sent to clients (REST and socket). */
export const serializeNotification = (doc, actor) => ({
  _id: doc._id,
  type: doc.type,
  actor,
  post: doc.post || null,
  text: doc.text,
  read: doc.read,
  createdAt: doc.createdAt,
  // Backwards-compatible fields used by the toast component.
  message: MESSAGES[doc.type]?.(actor?.username || 'Someone') || '',
  userDetails: actor,
  userId: actor?._id,
  postId: doc.post?._id || doc.post || undefined,
});

/**
 * Stores a notification and pushes it in real time. Never notifies yourself.
 * @param {{ recipient, actor, type, post?, text? }} input
 */
export const notify = async ({ recipient, actor, type, post = null, text = '' }) => {
  if (!recipient || !actor || String(recipient) === String(actor)) return null;
  if (await isBlockedBetween(recipient, actor)) return null;

  const filter = { recipient, actor, type, ...(type === 'like' ? { post } : {}) };
  const update = { recipient, actor, type, post, text: String(text).slice(0, 200), read: false };

  const doc = DEDUPE_TYPES.has(type)
    ? await Notification.findOneAndUpdate(
        filter,
        { $set: { ...update, createdAt: new Date() } },
        {
          upsert: true,
          new: true,
          timestamps: false,
        },
      )
    : await Notification.create(update);

  const [actorUser] = await Promise.all([
    User.findById(actor).select(ACTOR_FIELDS).lean(),
    doc.populate({ path: 'post', select: 'image' }),
  ]);
  const payload = serializeNotification(doc.toObject(), actorUser);
  emitToUser(recipient, 'notification', payload);
  return payload;
};

/** Removes a notification (e.g. after an unlike or a cancelled follow request). */
export const unnotify = (filter) => Notification.deleteMany(filter);
