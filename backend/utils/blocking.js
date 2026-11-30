import { User } from '../models/user.model.js';

/**
 * Block / mute relationships for one user.
 *  - hidden: everyone this user must not see or interact with (blocked by them, or blocking them)
 *  - muted:  people this user chose to hide from their feed and stories (still followed)
 */
export const getRelationshipFilters = async (userId) => {
  const [me, blockers] = await Promise.all([
    User.findById(userId).select('blocked muted').lean(),
    User.find({ blocked: userId }).distinct('_id'),
  ]);
  const blockedByMe = (me?.blocked || []).map(String);
  const blockedMe = blockers.map(String);
  return {
    blockedByMe: new Set(blockedByMe),
    blockedMe: new Set(blockedMe),
    hidden: new Set([...blockedByMe, ...blockedMe]),
    muted: new Set((me?.muted || []).map(String)),
  };
};

/** True if either user has blocked the other. */
export const isBlockedBetween = async (a, b) =>
  Boolean(
    await User.exists({
      $or: [
        { _id: a, blocked: b },
        { _id: b, blocked: a },
      ],
    }),
  );
