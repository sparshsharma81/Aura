import mongoose from 'mongoose';

import config from '../config/env.js';
import { MAX_IMAGE_BYTES } from '../middlewares/multer.js';
import { Comment } from '../models/comment.model.js';
import { Notification } from '../models/notification.model.js';
import { Post } from '../models/post.model.js';
import { User } from '../models/user.model.js';
import { uploadImage, uploadVideo } from '../utils/cloudinary.js';
import { getRelationshipFilters, isBlockedBetween } from '../utils/blocking.js';
import { containsBlockedWords, escapeRegExp } from '../utils/moderation.js';
import { notify, unnotify } from '../utils/notify.js';
import { extractHashtags, extractMentions } from '../utils/text.js';

const AUTHOR_FIELDS = 'username profilePicture';
const PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 30;
const MAX_VIDEOS_PER_POST = 1;

const populatePostDetails = (query) =>
  query.populate({ path: 'author', select: `${AUTHOR_FIELDS} isPrivate` }).populate({
    path: 'comments',
    options: { sort: { createdAt: -1 } },
    populate: { path: 'author', select: AUTHOR_FIELDS },
  });

const isAdmin = (userId) => Boolean(config.adminUserId) && userId === config.adminUserId;

/** Ids of authors whose posts `viewerId` may see: public accounts, followed private accounts, themself. */
const visibleAuthorIds = async (viewerId, { excludeMuted = false } = {}) => {
  const [publicIds, followedPrivateIds, { hidden, muted }] = await Promise.all([
    User.find({ isPrivate: false }).distinct('_id'),
    User.find({ isPrivate: true, followers: viewerId }).distinct('_id'),
    getRelationshipFilters(viewerId),
  ]);
  const skip = (id) => hidden.has(String(id)) || (excludeMuted && muted.has(String(id)));
  return [...publicIds, ...followedPrivateIds]
    .filter((id) => !skip(id))
    .concat(new mongoose.Types.ObjectId(viewerId));
};

const canViewAuthor = async (viewerId, authorId) => {
  if (String(viewerId) === String(authorId)) return true;
  if (await isBlockedBetween(viewerId, authorId)) return false;
  const author = await User.findById(authorId).select('isPrivate followers').lean();
  if (!author) return false;
  return !author.isPrivate || (author.followers || []).some((id) => String(id) === String(viewerId));
};

/** Cursor pagination: posts older than the post `before` (stable for equal timestamps). */
const olderThan = async (beforeId) => {
  if (!beforeId || !mongoose.isValidObjectId(beforeId)) return {};
  const pivot = await Post.findById(beforeId).select('createdAt').lean();
  if (!pivot) return {};
  return {
    $or: [{ createdAt: { $lt: pivot.createdAt } }, { createdAt: pivot.createdAt, _id: { $lt: pivot._id } }],
  };
};

const pageSize = (value) => Math.min(Math.max(Number.parseInt(value, 10) || PAGE_SIZE, 1), MAX_PAGE_SIZE);

const findPage = async (filter, req) => {
  const limit = pageSize(req.query.limit);
  const cursor = await olderThan(req.query.before);
  const posts = await populatePostDetails(
    Post.find({ ...filter, ...cursor })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1),
  );
  const hasMore = posts.length > limit;
  const page = posts.slice(0, limit);
  return { posts: page, hasMore, nextCursor: hasMore ? page[page.length - 1]._id : null };
};

/** Notifies users @mentioned in `text` (only those not already in `previous`). */
const notifyMentions = async ({ text, previous = '', actor, post }) => {
  const before = new Set(extractMentions(previous).map((u) => u.toLowerCase()));
  const usernames = extractMentions(text).filter((u) => !before.has(u.toLowerCase()));
  if (!usernames.length) return;
  const users = await User.find({
    username: { $in: usernames.map((u) => new RegExp(`^${escapeRegExp(u)}$`, 'i')) },
  })
    .select('_id')
    .lean();
  await Promise.all(
    users.map((u) => notify({ recipient: u._id, actor, type: 'mention', post, text: text.slice(0, 120) })),
  );
};

/**
 * POST /api/v1/post/addpost — multipart: `media` (up to 10 photos/videos) or legacy `image`, plus `caption`.
 */
export const addNewPost = async (req, res) => {
  const caption = typeof req.body.caption === 'string' ? req.body.caption.trim() : '';
  const authorId = req.id;
  const files = [...(req.files?.media || []), ...(req.files?.image || [])];

  if (files.length === 0) {
    return res.status(400).json({ success: false, message: 'Add at least one photo or video' });
  }
  if (caption.length > 2200) {
    return res.status(400).json({ success: false, message: 'Captions can be at most 2200 characters' });
  }
  const videos = files.filter((f) => f.mimetype.startsWith('video/'));
  if (videos.length > MAX_VIDEOS_PER_POST) {
    return res.status(400).json({ success: false, message: 'A post can contain at most one video' });
  }
  const oversizedImage = files.find((f) => f.mimetype.startsWith('image/') && f.size > MAX_IMAGE_BYTES);
  if (oversizedImage) {
    return res.status(400).json({ success: false, message: 'Photos can be at most 10 MB each' });
  }

  // Upload in order so the carousel keeps the user's chosen order.
  const media = [];
  for (const file of files) {
    if (file.mimetype.startsWith('video/')) {
      const video = await uploadVideo(file.buffer, { folder: 'aura/posts' });
      media.push({ type: 'video', url: video.url, poster: video.poster });
    } else {
      media.push({
        type: 'image',
        url: await uploadImage(file.buffer, { size: 1080, folder: 'aura/posts' }),
      });
    }
  }

  const post = await Post.create({
    caption,
    image: media[0].poster || media[0].url,
    media,
    hashtags: extractHashtags(caption),
    author: authorId,
  });
  await User.updateOne({ _id: authorId }, { $push: { posts: post._id } });
  await post.populate({ path: 'author', select: '-password -email -followRequests' });
  await notifyMentions({ text: caption, actor: authorId, post: post._id });

  return res.status(201).json({ success: true, message: 'Post created successfully', post });
};

/** GET /api/v1/post/all?before=<postId>&limit=10 — the home feed, newest first, paginated. */
export const getAllPosts = async (req, res) => {
  const page = await findPage(
    { author: { $in: await visibleAuthorIds(req.id, { excludeMuted: true }) } },
    req,
  );
  return res.status(200).json({ success: true, message: 'Posts fetched successfully', ...page });
};

/** GET /api/v1/post/tag/:tag — posts with a hashtag (only those the viewer may see). */
export const getPostsByTag = async (req, res) => {
  const tag = String(req.params.tag || '')
    .replace(/^#/, '')
    .toLowerCase()
    .slice(0, 50);
  if (!tag) return res.status(400).json({ success: false, message: 'Hashtag is required' });

  const [page, total] = await Promise.all([
    findPage({ hashtags: tag, author: { $in: await visibleAuthorIds(req.id) } }, req),
    Post.countDocuments({ hashtags: tag }),
  ]);
  return res.status(200).json({ success: true, tag, total, ...page });
};

/** GET /api/v1/post/:id — a single post (e.g. opened from a notification). */
export const getPost = async (req, res) => {
  const post = await populatePostDetails(Post.findById(req.params.id));
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
  if (!(await canViewAuthor(req.id, post.author._id))) {
    return res.status(403).json({ success: false, message: 'This post is from a private account' });
  }
  return res.status(200).json({ success: true, post });
};

/** GET /api/v1/post/userpost/all — the logged-in user's own posts. */
export const getUserPost = async (req, res) => {
  const posts = await populatePostDetails(Post.find({ author: req.id }).sort({ createdAt: -1 }));
  return res.status(200).json({ success: true, posts });
};

/** PATCH /api/v1/post/:id — edit the caption (author only). */
export const editPost = async (req, res) => {
  const caption = typeof req.body.caption === 'string' ? req.body.caption.trim() : null;
  if (caption === null) return res.status(400).json({ success: false, message: 'Caption is required' });
  if (caption.length > 2200) {
    return res.status(400).json({ success: false, message: 'Captions can be at most 2200 characters' });
  }

  const post = await Post.findById(req.params.id).select('author caption');
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
  if (String(post.author) !== req.id) return res.status(403).json({ success: false, message: 'Forbidden' });

  const previous = post.caption;
  await Post.updateOne(
    { _id: post._id },
    { $set: { caption, hashtags: extractHashtags(caption), editedAt: new Date() } },
  );
  await notifyMentions({ text: caption, previous, actor: req.id, post: post._id });

  const updated = await populatePostDetails(Post.findById(post._id));
  return res.status(200).json({ success: true, message: 'Post updated', post: updated });
};

/** GET /api/v1/post/:id/like */
export const likePost = async (req, res) => {
  const userId = req.id;
  const target = await Post.findById(req.params.id).select('author').lean();
  if (target && (await isBlockedBetween(userId, target.author))) {
    return res.status(403).json({ success: false, message: "You can't interact with this post" });
  }
  const post = await Post.findByIdAndUpdate(req.params.id, { $addToSet: { likes: userId } });
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

  const alreadyLiked = post.likes.some((id) => id.toString() === userId);
  if (!alreadyLiked) await notify({ recipient: post.author, actor: userId, type: 'like', post: post._id });

  return res.status(200).json({ success: true, message: 'Post liked successfully' });
};

/** GET /api/v1/post/:id/dislike */
export const dislikePost = async (req, res) => {
  const post = await Post.findByIdAndUpdate(req.params.id, { $pull: { likes: req.id } });
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
  await unnotify({ recipient: post.author, actor: req.id, type: 'like', post: post._id });

  return res.status(200).json({ success: true, message: 'Post disliked successfully' });
};

/** POST /api/v1/post/:id/comment */
export const addComment = async (req, res) => {
  const postId = req.params.id;
  const authorId = req.id;
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';

  if (!text) return res.status(400).json({ success: false, message: 'Comment text is required' });
  if (text.length > 500) {
    return res.status(400).json({ success: false, message: 'Comments can be at most 500 characters' });
  }
  if (containsBlockedWords(text)) {
    return res.status(400).json({ success: false, message: 'Your comment contains blocked words.' });
  }

  const post = await Post.findById(postId).select('author');
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });
  if (await isBlockedBetween(authorId, post.author)) {
    return res.status(403).json({ success: false, message: "You can't comment on this post" });
  }

  const comment = await Comment.create({ text, author: authorId, post: postId });
  await Post.updateOne({ _id: postId }, { $push: { comments: comment._id } });
  await comment.populate({ path: 'author', select: AUTHOR_FIELDS });

  await notify({ recipient: post.author, actor: authorId, type: 'comment', post: post._id, text });
  await notifyMentions({ text, actor: authorId, post: post._id });

  return res.status(201).json({ success: true, message: 'Comment added', comment });
};

/** GET|POST /api/v1/post/:id/comment/all */
export const getCommentsOfPost = async (req, res) => {
  const comments = await Comment.find({ post: req.params.id })
    .sort({ createdAt: -1 })
    .populate('author', AUTHOR_FIELDS);

  return res.status(200).json({ success: true, comments });
};

/** DELETE /api/v1/post/delete/:id — the author or the admin can delete a post. */
export const deletePost = async (req, res) => {
  const postId = req.params.id;
  const post = await Post.findById(postId).select('author');
  if (!post) return res.status(404).json({ success: false, message: 'Post not found' });

  if (post.author.toString() !== req.id && !isAdmin(req.id)) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }

  await Promise.all([
    Post.deleteOne({ _id: postId }),
    Comment.deleteMany({ post: postId }),
    Notification.deleteMany({ post: postId }),
    User.updateOne({ _id: post.author }, { $pull: { posts: postId } }),
    User.updateMany({ bookmarks: postId }, { $pull: { bookmarks: postId } }),
  ]);

  return res.status(200).json({ success: true, message: 'Post deleted' });
};

/** GET /api/v1/post/:id/bookmark — toggles a bookmark. */
export const bookmarkPost = async (req, res) => {
  const postId = req.params.id;

  const [postExists, user] = await Promise.all([
    Post.exists({ _id: postId }),
    User.findById(req.id).select('bookmarks'),
  ]);
  if (!postExists) return res.status(404).json({ success: false, message: 'Post not found' });
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });

  if (user.bookmarks.some((id) => id.toString() === postId)) {
    await User.updateOne({ _id: req.id }, { $pull: { bookmarks: postId } });
    return res.status(200).json({ success: true, type: 'unsaved', message: 'Post removed from bookmarks' });
  }

  await User.updateOne({ _id: req.id }, { $addToSet: { bookmarks: postId } });
  return res.status(200).json({ success: true, type: 'saved', message: 'Post bookmarked' });
};
