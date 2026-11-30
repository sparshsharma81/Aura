import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const REPORT_REASONS = [
  'spam',
  'nudity',
  'hate',
  'harassment',
  'violence',
  'false_information',
  'scam',
  'self_harm',
  'other',
];
export const REPORT_TARGETS = ['post', 'comment', 'message', 'user'];

const reportSchema = new mongoose.Schema(
  {
    reporter: { type: ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: REPORT_TARGETS, required: true },
    targetId: { type: ObjectId, required: true },
    // The account responsible for the reported content (for the admin's overview).
    targetUser: { type: ObjectId, ref: 'User', default: null },
    // Snapshot so the admin sees what was reported even if it is edited or deleted later.
    snapshot: {
      type: new mongoose.Schema({ text: String, image: String }, { _id: false }),
      default: undefined,
    },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, default: '', trim: true, maxlength: 500 },
    status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
    resolution: { type: String, default: '' },
    resolvedBy: { type: ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ reporter: 1, targetType: 1, targetId: 1 });

export const Report = mongoose.model('Report', reportSchema);
