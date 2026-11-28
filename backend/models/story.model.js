import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

const storySchema = new mongoose.Schema(
  {
    author: { type: ObjectId, ref: 'User', required: true },
    image: { type: String, required: true },
    caption: { type: String, default: '', trim: true, maxlength: 200 },
    viewers: [
      {
        _id: false,
        user: { type: ObjectId, ref: 'User', required: true },
        viewedAt: { type: Date, default: Date.now },
      },
    ],
    // MongoDB deletes the document automatically once this time has passed (TTL index).
    expiresAt: { type: Date, default: () => new Date(Date.now() + STORY_LIFETIME_MS) },
  },
  { timestamps: true },
);

storySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
storySchema.index({ author: 1, createdAt: 1 });

export const Story = mongoose.model('Story', storySchema);
