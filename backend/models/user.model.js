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
    // Hash of the owner's follow code (a number they choose); never sent to clients.
    followCodeHash: { type: String, select: false, default: null },
    // People this user blocked (two-way invisibility) and muted (hidden from their feed only).
    blocked: [{ type: ObjectId, ref: 'User' }],
    muted: [{ type: ObjectId, ref: 'User' }],
    posts: [{ type: ObjectId, ref: 'Post' }],
    bookmarks: [{ type: ObjectId, ref: 'Post' }],
  },
  { timestamps: true },
);

export const User = mongoose.model('User', userSchema);
