import mongoose from 'mongoose';

/**
 * Keyset (cursor) pagination over `{ createdAt: -1, _id: -1 }`.
 * A cursor is an opaque base64url string of "<createdAt ISO>|<_id>" of the last item of a page,
 * so the next page is a single index range scan: no skip, no lookup of a pivot document.
 */

export const encodeCursor = (doc) =>
  doc ? Buffer.from(`${new Date(doc.createdAt).toISOString()}|${doc._id}`).toString('base64url') : null;

export const decodeCursor = (cursor) => {
  if (typeof cursor !== 'string' || !cursor) return null;
  try {
    const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime()) || !mongoose.isValidObjectId(id)) return null;
    return { createdAt, _id: new mongoose.Types.ObjectId(id) };
  } catch {
    return null;
  }
};

/** Filter for items strictly after `cursor` in newest-first order (`{}` for the first page). */
export const olderThanFilter = (cursor) =>
  cursor
    ? {
        $or: [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ],
      }
    : {};

export const NEWEST_FIRST = { createdAt: -1, _id: -1 };

export const pageLimit = (value, { fallback, max }) =>
  Math.min(Math.max(Number.parseInt(value, 10) || fallback, 1), max);

/** Runs `query` with limit+1 to learn whether another page exists. */
export const toPage = (items, limit) => {
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  return { items: page, hasMore, nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null };
};
