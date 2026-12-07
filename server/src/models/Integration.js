import mongoose from 'mongoose';
const { Schema } = mongoose;
const integrationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  provider: { type: String, enum: ['kdp', 'amazon-ads', 'csv-import'], required: true },
  marketplace: { type: String, default: 'amazon.com' },
  status: { type: String, enum: ['connected', 'disconnected', 'error', 'pending'], default: 'pending' },
  credentialsEncrypted: { type: String, select: false },
  lastSyncAt: { type: Date },
  lastError: { type: String },
  meta: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
integrationSchema.index({ workspaceId: 1, provider: 1, marketplace: 1 }, { unique: true });
export default mongoose.model('Integration', integrationSchema);
