import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const MESSAGE_KINDS = ['text', 'image', 'story_reply', 'story_reaction', 'call'];

const messageSchema = new mongoose.Schema(
  {
    senderId: { type: ObjectId, ref: 'User', required: true },
    receiverId: { type: ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: MESSAGE_KINDS, default: 'text' },
    // Text (or the emoji for a story reaction). Empty for photo-only messages and call logs.
    message: { type: String, default: '', trim: true, maxlength: 2000 },
    image: { type: String, default: '' },
    // Snapshot of the story being replied to (stories expire, the reply should still make sense).
    story: {
      type: new mongoose.Schema({ storyId: ObjectId, image: String, authorId: ObjectId }, { _id: false }),
      default: undefined,
    },
    // Snapshot of the message being replied to.
    replyTo: {
      type: new mongoose.Schema(
        { messageId: ObjectId, senderId: ObjectId, text: String, image: String },
        { _id: false },
      ),
      default: undefined,
    },
    reactions: {
      type: [new mongoose.Schema({ user: { type: ObjectId, ref: 'User' }, emoji: String }, { _id: false })],
      default: [],
    },
    call: {
      type: new mongoose.Schema(
        {
          type: { type: String, enum: ['audio', 'video'] },
          status: { type: String, enum: ['completed', 'missed', 'declined'] },
          duration: { type: Number, default: 0 }, // seconds
        },
        { _id: false },
      ),
      default: undefined,
    },
    // When the receiver saw the message (null = unread).
    seenAt: { type: Date, default: null },
  },
  { timestamps: true },
);

messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, seenAt: 1 });

export const Message = mongoose.model('Message', messageSchema);
