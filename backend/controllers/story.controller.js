import config from '../config/env.js';
import { Story } from '../models/story.model.js';
import { User } from '../models/user.model.js';
import { getRelationshipFilters } from '../utils/blocking.js';
import { uploadImage } from '../utils/cloudinary.js';

const MAX_ACTIVE_STORIES = 30;
const USER_FIELDS = 'username profilePicture';

const active = () => ({ expiresAt: { $gt: new Date() } });

/** Shapes a story for the client; viewer details are only included for the author. */
const serialize = (story, viewerId) => {
  const isMine = String(story.author._id || story.author) === String(viewerId);
  const viewers = story.viewers || [];
  return {
    _id: story._id,
    image: story.image,
    caption: story.caption,
    createdAt: story.createdAt,
    expiresAt: story.expiresAt,
    seen: isMine || viewers.some((v) => String(v.user?._id || v.user) === String(viewerId)),
    ...(isMine ? { viewCount: viewers.length } : {}),
  };
};

/** POST /api/v1/story (multipart: `image`, optional `caption`) */
export const createStory = async (req, res) => {
  if (!req.file)
    return res.status(400).json({ success: false, message: 'Please choose a photo for your story' });

  const caption = typeof req.body.caption === 'string' ? req.body.caption.trim() : '';
  if (caption.length > 200) {
    return res.status(400).json({ success: false, message: 'Captions can be at most 200 characters' });
  }

  const count = await Story.countDocuments({ author: req.id, ...active() });
  if (count >= MAX_ACTIVE_STORIES) {
    return res
      .status(400)
      .json({ success: false, message: `You can have at most ${MAX_ACTIVE_STORIES} active stories` });
  }

  const image = await uploadImage(req.file.buffer, { size: 1080, folder: 'aura/stories' });
  const story = await Story.create({ author: req.id, image, caption });

  return res.status(201).json({ success: true, message: 'Story shared', story: serialize(story, req.id) });
};

/**
 * GET /api/v1/story/feed — active stories from you and the people you follow,
 * grouped by author: your own first, then unseen, then most recent.
 */
export const getStoryFeed = async (req, res) => {
  const me = await User.findById(req.id).select('following').lean();
  if (!me) return res.status(404).json({ success: false, message: 'User not found' });

  const { hidden, muted } = await getRelationshipFilters(req.id);
  const authorIds = [
    req.id,
    ...(me.following || []).map(String).filter((id) => !hidden.has(id) && !muted.has(id)),
  ];
  const stories = await Story.find({ author: { $in: authorIds }, ...active() })
    .sort({ createdAt: 1 })
    .populate({ path: 'author', select: USER_FIELDS })
    .lean();

  const groups = new Map();
  for (const story of stories) {
    if (!story.author) continue; // author deleted
    const key = String(story.author._id);
    if (!groups.has(key)) groups.set(key, { user: story.author, stories: [] });
    groups.get(key).stories.push(serialize(story, req.id));
  }

  const feed = [...groups.values()].map((group) => ({
    ...group,
    isMine: String(group.user._id) === req.id,
    hasUnseen: group.stories.some((s) => !s.seen),
    latestAt: group.stories[group.stories.length - 1].createdAt,
  }));

  feed.sort((a, b) => {
    if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    return new Date(b.latestAt) - new Date(a.latestAt);
  });

  return res.status(200).json({ success: true, feed });
};

/** Loads an active story and checks the current user may see it (author or follower). */
const findVisibleStory = async (storyId, viewerId) => {
  const story = await Story.findOne({ _id: storyId, ...active() });
  if (!story) return { error: 404 };
  if (String(story.author) === viewerId) return { story, isAuthor: true };
  const follows = await User.exists({ _id: viewerId, following: story.author });
  return follows ? { story, isAuthor: false } : { error: 403 };
};

/** POST /api/v1/story/:id/view — records that the current user saw the story. */
export const viewStory = async (req, res) => {
  const { story, isAuthor, error } = await findVisibleStory(req.params.id, req.id);
  if (error === 404) return res.status(404).json({ success: false, message: 'Story not found or expired' });
  if (error) return res.status(403).json({ success: false, message: 'You cannot view this story' });

  if (!isAuthor) {
    // Atomic "add if not already there" for subdocuments.
    await Story.updateOne(
      { _id: story._id, 'viewers.user': { $ne: req.id } },
      { $push: { viewers: { user: req.id, viewedAt: new Date() } } },
    );
  }
  return res.status(200).json({ success: true });
};

/** GET /api/v1/story/:id/viewers — author only. */
export const getStoryViewers = async (req, res) => {
  const story = await Story.findOne({ _id: req.params.id, ...active() })
    .select('author viewers')
    .populate({ path: 'viewers.user', select: USER_FIELDS })
    .lean();
  if (!story) return res.status(404).json({ success: false, message: 'Story not found or expired' });
  if (String(story.author) !== req.id) {
    return res.status(403).json({ success: false, message: 'Only the author can see who viewed a story' });
  }

  const viewers = story.viewers
    .filter((v) => v.user)
    .sort((a, b) => new Date(b.viewedAt) - new Date(a.viewedAt))
    .map((v) => ({ user: v.user, viewedAt: v.viewedAt }));

  return res.status(200).json({ success: true, viewers });
};

/** DELETE /api/v1/story/:id — the author or the admin. */
export const deleteStory = async (req, res) => {
  const story = await Story.findById(req.params.id).select('author');
  if (!story) return res.status(404).json({ success: false, message: 'Story not found' });

  const isAdmin = config.adminUserId && req.id === config.adminUserId;
  if (String(story.author) !== req.id && !isAdmin) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }

  await Story.deleteOne({ _id: story._id });
  return res.status(200).json({ success: true, message: 'Story deleted' });
};
