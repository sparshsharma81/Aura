/**
 * Removes dangling references left behind by deleted users, posts, comments and messages
 * (e.g. a like from a user who no longer exists, or a conversation with a deleted account).
 *
 * Usage:
 *   npm run db:cleanup            # dry run: report only, changes nothing
 *   npm run db:cleanup -- --apply # apply the changes
 */
import mongoose from 'mongoose';

import config from '../config/env.js';
import { Comment } from '../models/comment.model.js';
import { Conversation } from '../models/conversation.model.js';
import { Message } from '../models/message.model.js';
import { Post } from '../models/post.model.js';
import { User } from '../models/user.model.js';

const apply = process.argv.includes('--apply');

const idSet = async (Model) => new Set((await Model.find().distinct('_id')).map(String));
const missing = (ids, existing) => (ids || []).filter((id) => !existing.has(String(id)));

const run = async () => {
  await mongoose.connect(config.mongoUrl);
  console.info(`[cleanup] Connected (${apply ? 'APPLY' : 'DRY RUN'})`);

  const [userIds, postIds, commentIds, messageIds] = await Promise.all([
    idSet(User),
    idSet(Post),
    idSet(Comment),
    idSet(Message),
  ]);

  const summary = {};
  const record = (label, count) => {
    if (count > 0) summary[label] = (summary[label] || 0) + count;
  };
  const updates = [];

  for (const post of await Post.find().select('likes comments').lean()) {
    const likes = missing(post.likes, userIds);
    const comments = missing(post.comments, commentIds);
    record('post likes from deleted users', likes.length);
    record('post links to deleted comments', comments.length);
    if (likes.length || comments.length) {
      updates.push(() =>
        Post.updateOne({ _id: post._id }, { $pull: { likes: { $in: likes }, comments: { $in: comments } } }),
      );
    }
  }

  for (const user of await User.find().select('followers following posts bookmarks').lean()) {
    const followers = missing(user.followers, userIds);
    const following = missing(user.following, userIds);
    const posts = missing(user.posts, postIds);
    const bookmarks = missing(user.bookmarks, postIds);
    record('followers that no longer exist', followers.length);
    record('following entries that no longer exist', following.length);
    record('user links to deleted posts', posts.length);
    record('bookmarks of deleted posts', bookmarks.length);
    if (followers.length || following.length || posts.length || bookmarks.length) {
      updates.push(() =>
        User.updateOne(
          { _id: user._id },
          {
            $pull: {
              followers: { $in: followers },
              following: { $in: following },
              posts: { $in: posts },
              bookmarks: { $in: bookmarks },
            },
          },
        ),
      );
    }
  }

  const orphanComments = await Comment.find({
    $or: [{ post: { $nin: [...postIds] } }, { author: { $nin: [...userIds] } }],
  }).distinct('_id');
  record('comments on deleted posts / by deleted users', orphanComments.length);
  if (orphanComments.length) updates.push(() => Comment.deleteMany({ _id: { $in: orphanComments } }));

  const orphanConversations = await Conversation.find({
    participants: { $elemMatch: { $nin: [...userIds] } },
  })
    .select('messages')
    .lean();
  record('conversations with deleted users', orphanConversations.length);
  if (orphanConversations.length) {
    updates.push(() => Conversation.deleteMany({ _id: { $in: orphanConversations.map((c) => c._id) } }));
  }

  const orphanMessages = await Message.find({
    $or: [{ senderId: { $nin: [...userIds] } }, { receiverId: { $nin: [...userIds] } }],
  }).distinct('_id');
  record('messages with deleted users', orphanMessages.length);
  if (orphanMessages.length) updates.push(() => Message.deleteMany({ _id: { $in: orphanMessages } }));

  for (const conversation of await Conversation.find().select('messages').lean()) {
    const stale = missing(conversation.messages, messageIds);
    record('conversation links to deleted messages', stale.length);
    if (stale.length) {
      updates.push(() =>
        Conversation.updateOne({ _id: conversation._id }, { $pull: { messages: { $in: stale } } }),
      );
    }
  }

  if (Object.keys(summary).length === 0) {
    console.info('[cleanup] No dangling references found.');
  } else {
    console.table(summary);
    if (apply) {
      for (const update of updates) await update();
      console.info(`[cleanup] Applied ${updates.length} updates.`);
    } else {
      console.info('[cleanup] Dry run only. Re-run with --apply to fix these.');
    }
  }

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('[cleanup] Failed:', error);
  await mongoose.disconnect();
  process.exit(1);
});
