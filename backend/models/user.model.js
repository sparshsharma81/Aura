import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, trim: true },
    password: { type: String, required: true },
    profilePicture: { type: String, default: '' },
    bio: { type: String, default: '', maxlength: 300 },
    gender: { type: String, enum: ['male', 'female'] },
    isPrivate: { type: Boolean, default: false },
    followers: [{ type: ObjectId, ref: 'User' }],
    following: [{ type: ObjectId, ref: 'User' }],
    // Pending requests to follow this (private) account.
    followRequests: [{ type: ObjectId, ref: 'User' }],
    // Secret for this account's rotating follow code; never sent to clients.
    followCodeSecret: { type: String, select: false, default: null },
    posts: [{ type: ObjectId, ref: 'Post' }],
    bookmarks: [{ type: ObjectId, ref: 'Post' }],
  },
  { timestamps: true },
);

export const User = mongoose.model('User', userSchema);
