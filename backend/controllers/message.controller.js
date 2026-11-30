import mongoose from 'mongoose';

import { Conversation } from '../models/conversation.model.js';
import { Message } from '../models/message.model.js';
import { Story } from '../models/story.model.js';
import { User } from '../models/user.model.js';
import { emitToUser } from '../socket/socket.js';
import { getRelationshipFilters, isBlockedBetween } from '../utils/blocking.js';
import { createMessage } from '../utils/chatMessages.js';
import { uploadImage } from '../utils/cloudinary.js';

const USER_FIELDS = 'username profilePicture';
const HISTORY_LIMIT = 50;
export const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '😡', '👍', '🔥', '👏'];

const between = (a, b) => ({
  $or: [
    { senderId: a, receiverId: b },
    { senderId: b, receiverId: a },
  ],
});

/** Marks everything `otherId` sent to `me` as seen and tells `otherId` in real time. */
const markSeen = async (me, otherId) => {
  const seenAt = new Date();
  const { modifiedCount } = await Message.updateMany(
    { senderId: otherId, receiverId: me, seenAt: { $type: 'null' } },
    { $set: { seenAt } },
  );
  if (modifiedCount > 0) emitToUser(otherId, 'messagesSeen', { by: me, seenAt });
  return modifiedCount;
};

/**
 * POST /api/v1/message/send/:id
 * JSON or multipart body:
 *   textMessage  – text (or the emoji, for story reactions)
 *   image        – optional photo (multipart)
 *   replyToId    – optional id of the message being replied to
 *   storyId      – optional story being replied/reacted to (kind: 'story_reply' | 'story_reaction')
 */
export const sendMessage = async (req, res) => {
  const senderId = req.id;
  const receiverId = req.params.id;
  const text = typeof req.body.textMessage === 'string' ? req.body.textMessage.trim() : '';
  const { replyToId, storyId } = req.body;

  if (!text && !req.file) return res.status(400).json({ success: false, message: 'Message cannot be empty' });
  if (text.length > 2000) {
    return res.status(400).json({ success: false, message: 'Messages can be at most 2000 characters' });
  }
  if (senderId === receiverId) {
    return res.status(400).json({ success: false, message: 'You cannot message yourself' });
  }
  if (await isBlockedBetween(senderId, receiverId)) {
    return res.status(403).json({ success: false, message: "You can't message this account" });
  }
  if (!(await User.exists({ _id: receiverId }))) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }

  const fields = { message: text, kind: 'text' };

  if (storyId) {
    if (!mongoose.isValidObjectId(storyId)) {
      return res.status(400).json({ success: false, message: 'Invalid story' });
    }
    const story = await Story.findOne({ _id: storyId, expiresAt: { $gt: new Date() } }).lean();
    if (!story || String(story.author) !== receiverId) {
      return res.status(404).json({ success: false, message: 'Story not found or expired' });
    }
    const canSee = await User.exists({ _id: senderId, following: story.author });
    if (!canSee) return res.status(403).json({ success: false, message: 'You cannot reply to this story' });
    fields.kind = req.body.kind === 'story_reaction' ? 'story_reaction' : 'story_reply';
    if (fields.kind === 'story_reaction' && !REACTION_EMOJIS.includes(text)) {
      return res.status(400).json({ success: false, message: 'Unsupported reaction' });
    }
    fields.story = { storyId: story._id, image: story.image, authorId: story.author };
  }

  if (replyToId) {
    if (!mongoose.isValidObjectId(replyToId)) {
      return res.status(400).json({ success: false, message: 'Invalid reply' });
    }
    const original = await Message.findOne({ _id: replyToId, ...between(senderId, receiverId) }).lean();
    if (!original) {
      return res.status(404).json({ success: false, message: 'The message you replied to was not found' });
    }
    fields.replyTo = {
      messageId: original._id,
      senderId: original.senderId,
      text: (original.message || '').slice(0, 200),
      image: original.image || '',
    };
  }

  if (req.file) {
    fields.image = await uploadImage(req.file.buffer, { size: 1280, folder: 'aura/messages' });
    if (fields.kind === 'text') fields.kind = 'image';
  }

  const newMessage = await createMessage({ senderId, receiverId, ...fields });
  return res.status(201).json({ success: true, newMessage });
};

/** POST /api/v1/message/:messageId/react — body: { emoji } (the same emoji again removes it). */
export const reactToMessage = async (req, res) => {
  const { emoji } = req.body;
  if (!REACTION_EMOJIS.includes(emoji)) {
    return res.status(400).json({ success: false, message: 'Unsupported reaction' });
  }

  const message = await Message.findById(req.params.messageId);
  if (!message) return res.status(404).json({ success: false, message: 'Message not found' });
  const participants = [String(message.senderId), String(message.receiverId)];
  if (!participants.includes(req.id)) return res.status(403).json({ success: false, message: 'Forbidden' });

  const existing = message.reactions.find((r) => String(r.user) === req.id);
  message.reactions = message.reactions.filter((r) => String(r.user) !== req.id);
  if (!existing || existing.emoji !== emoji) message.reactions.push({ user: req.id, emoji });
  await message.save();

  const payload = { messageId: message._id, reactions: message.reactions };
  participants.forEach((userId) => emitToUser(userId, 'messageReaction', payload));
  return res.status(200).json({ success: true, ...payload });
};

/**
 * GET /api/v1/message/all/:id?before=<messageId> — latest messages with :id, oldest first.
 * Opening a conversation marks the other person's messages as seen.
 */
export const getMessage = async (req, res) => {
  const me = req.id;
  const otherId = req.params.id;
  const filter = between(me, otherId);

  if (req.query.before && mongoose.isValidObjectId(req.query.before)) {
    const pivot = await Message.findById(req.query.before).select('createdAt').lean();
    if (pivot) filter.createdAt = { $lt: pivot.createdAt };
  }

  const latest = await Message.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(HISTORY_LIMIT + 1)
    .lean();
  const hasMore = latest.length > HISTORY_LIMIT;
  const messages = latest.slice(0, HISTORY_LIMIT).reverse();

  if (!req.query.before) await markSeen(me, otherId);

  return res.status(200).json({ success: true, messages, hasMore });
};

/** POST /api/v1/message/seen/:id — mark messages from :id as seen (their chat is open). */
export const markMessagesSeen = async (req, res) => {
  const updated = await markSeen(req.id, req.params.id);
  return res.status(200).json({ success: true, updated });
};

/** GET /api/v1/message/conversations — inbox, most recent first, with unread counts. */
export const getConversations = async (req, res) => {
  const me = new mongoose.Types.ObjectId(req.id);

  const [conversations, unread] = await Promise.all([
    Conversation.find({ participants: me })
      .sort({ updatedAt: -1 })
      .limit(100)
      .select('participants lastMessage messages updatedAt')
      .populate({ path: 'participants', select: USER_FIELDS })
      .lean(),
    Message.aggregate([
      { $match: { receiverId: me, seenAt: { $type: 'null' } } },
      { $group: { _id: '$senderId', count: { $sum: 1 } } },
    ]),
  ]);

  const unreadBySender = new Map(unread.map((u) => [String(u._id), u.count]));

  // Older conversations predate `lastMessage`; fall back to the last id in `messages`.
  const lastIdOf = (c) => c.lastMessage || c.messages?.[c.messages.length - 1] || null;
  const lastIds = conversations.map(lastIdOf).filter(Boolean);
  const lastMessages = new Map(
    (await Message.find({ _id: { $in: lastIds } }).lean()).map((m) => [String(m._id), m]),
  );

  const { hidden } = await getRelationshipFilters(req.id);
  const inbox = conversations
    .map((c) => {
      const user = c.participants.find((p) => p && String(p._id) !== req.id);
      if (!user || hidden.has(String(user._id))) return null; // deleted account, or blocked
      const lastMessage = lastMessages.get(String(lastIdOf(c))) || null;
      return {
        _id: c._id,
        user,
        lastMessage,
        unreadCount: unreadBySender.get(String(user._id)) || 0,
        updatedAt: lastMessage?.createdAt || c.updatedAt,
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

  return res.status(200).json({ success: true, conversations: inbox });
};
