import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const mediaSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['image', 'video'], required: true },
    url: { type: String, required: true },
    // Thumbnail for videos (also used in grids).
    poster: { type: String, default: '' },
  },
  { _id: false },
);

const postSchema = new mongoose.Schema(
  {
    caption: { type: String, default: '', maxlength: 2200 },
    // Cover image (first photo, or the video thumbnail). Kept for grids and older clients.
    image: { type: String, required: true },
    // All photos/videos of the post (carousel). Older posts only have `image`.
    media: { type: [mediaSchema], default: [] },
    hashtags: [{ type: String, lowercase: true }],
    author: { type: ObjectId, ref: 'User', required: true },
    likes: [{ type: ObjectId, ref: 'User' }],
    comments: [{ type: ObjectId, ref: 'Comment' }],
    editedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Keyset pagination indexes: equality field first, then the (createdAt, _id) sort key.
postSchema.index({ author: 1, createdAt: -1, _id: -1 });
postSchema.index({ createdAt: -1, _id: -1 });
postSchema.index({ hashtags: 1, createdAt: -1, _id: -1 });

export const Post = mongoose.model('Post', postSchema);
