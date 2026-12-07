import mongoose from 'mongoose';
const { Schema } = mongoose;
const syncJobSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  integrationId: { type: Schema.Types.ObjectId, ref: 'Integration' },
  kind: { type: String, enum: ['kdp-sales', 'kdp-royalties', 'kdp-kenp', 'amazon-ads', 'full'], required: true },
  status: { type: String, enum: ['queued', 'running', 'completed', 'failed', 'cancelled'], default: 'queued' },
  startedAt: { type: Date },
  finishedAt: { type: Date },
  recordsProcessed: { type: Number, default: 0 },
  recordsCreated: { type: Number, default: 0 },
  error: { type: String },
  meta: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
syncJobSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });
export default mongoose.model('SyncJob', syncJobSchema);
