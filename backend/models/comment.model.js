import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const commentSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 500 },
    author: { type: ObjectId, ref: 'User', required: true },
    post: { type: ObjectId, ref: 'Post', required: true },
  },
  { timestamps: true },
);

commentSchema.index({ post: 1, createdAt: -1, _id: -1 });

export const Comment = mongoose.model('Comment', commentSchema);
