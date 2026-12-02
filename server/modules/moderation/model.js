import mongoose from 'mongoose';

export const reportKinds = ['profile', 'organization', 'achievement', 'post'];
export const reportOutcomes = ['resolved', 'dismissed'];

const objectId = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  reporter: { type: objectId, ref: 'User', required: true, immutable: true },
  kind: { type: String, enum: reportKinds, required: true, immutable: true },
  subject: { type: objectId, required: true, immutable: true },
  claimKey: { type: String, default: '', immutable: true },
  targetLabel: { type: String, required: true, maxlength: 320, immutable: true },
  targetPath: { type: String, required: true, immutable: true },
  reason: { type: String, required: true, maxlength: 500, immutable: true },
  status: { type: String, enum: ['pending', ...reportOutcomes], default: 'pending', required: true },
  reviewer: { type: objectId, ref: 'User' },
  reviewedAt: Date,
  reviewNote: { type: String, maxlength: 500 },
}, { timestamps: true, strict: 'throw' });

schema.index({ reporter: 1, kind: 1, subject: 1, claimKey: 1 }, {
  unique: true,
  partialFilterExpression: { status: 'pending' },
});
schema.index({ status: 1, _id: -1 });
schema.index({ reporter: 1, _id: -1 });

export const ModerationReport = mongoose.model('ModerationReport', schema);
