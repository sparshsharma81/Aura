import { User } from '../models/user.model.js';
import { cached, TTL } from './cache.js';

const loadRelationships = async (userId) => {
  const [me, blockers] = await Promise.all([
    User.findById(userId).select('blocked muted').lean(),
    User.find({ blocked: userId }).distinct('_id'),
  ]);
  return {
    blockedByMe: (me?.blocked || []).map(String),
    blockedMe: blockers.map(String),
    muted: (me?.muted || []).map(String),
  };
};

/**
 * Block / mute relationships for one user (cached; invalidated by invalidate.users()).
 *  - hidden: everyone this user must not see or interact with (blocked by them, or blocking them)
 *  - muted:  people this user chose to hide from their feed and stories (still followed)
 */
export const getRelationshipFilters = async (userId) => {
  const { blockedByMe, blockedMe, muted } = await cached(`rel:${userId}`, TTL.relationships, () =>
    loadRelationships(userId),
  );
  return {
    blockedByMe: new Set(blockedByMe),
    blockedMe: new Set(blockedMe),
    hidden: new Set([...blockedByMe, ...blockedMe]),
    muted: new Set(muted),
  };
};

/** True if either user has blocked the other. */
export const isBlockedBetween = async (a, b) => (await getRelationshipFilters(a)).hidden.has(String(b));

/** isPrivate + follower ids of a user (cached), or null if the user does not exist. */
export const getAccess = (userId) =>
  cached(`access:${userId}`, TTL.access, async () => {
    const user = await User.findById(userId).select('isPrivate followers').lean();
    return user && { isPrivate: Boolean(user.isPrivate), followers: (user.followers || []).map(String) };
  });
