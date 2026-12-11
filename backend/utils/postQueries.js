import mongoose from 'mongoose';

import { Post } from '../models/post.model.js';
import { decodeCursor, NEWEST_FIRST, olderThanFilter, pageLimit, toPage } from './pagination.js';

const AUTHOR_FIELDS = 'username profilePicture';
const PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 30;

/**
 * Fields of a post in lists and on its own page. Comments are NOT embedded (a popular post can
 * have thousands); clients get `commentCount` and load comments page by page.
 */
export const POST_PROJECTION = {
  caption: 1,
  image: 1,
  media: 1,
  hashtags: 1,
  author: 1,
  likes: 1,
  editedAt: 1,
  createdAt: 1,
  updatedAt: 1,
  commentCount: { $size: { $ifNull: ['$comments', []] } },
};

export const findPosts = (filter) =>
  Post.find(filter, POST_PROJECTION)
    .populate({ path: 'author', select: `${AUTHOR_FIELDS} isPrivate` })
    .lean();

export const findPostById = async (id) => (await findPosts({ _id: id }).limit(1))[0] || null;

/**
 * The page position: `?cursor=<opaque>` (current clients) or `?before=<postId>` (older clients,
 * costs one extra lookup of that post).
 */
const resolveCursor = async ({ cursor, before }) => {
  const decoded = decodeCursor(cursor) || decodeCursor(before);
  if (decoded || !before || !mongoose.isValidObjectId(before)) return decoded;
  return Post.findById(before).select('createdAt').lean();
};

/** One newest-first page of posts matching `filter`: `{ posts, hasMore, nextCursor }`. */
export const findPostPage = async (filter, { cursor, before, limit: rawLimit } = {}) => {
  const limit = pageLimit(rawLimit, { fallback: PAGE_SIZE, max: MAX_PAGE_SIZE });
  const position = await resolveCursor({ cursor, before });
  const posts = await findPosts({ ...filter, ...olderThanFilter(position) })
    .sort(NEWEST_FIRST)
    .limit(limit + 1);
  const { items, hasMore, nextCursor } = toPage(posts, limit);
  return { posts: items, hasMore, nextCursor };
};
