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
  // Retry bookkeeping: how many retries the scheduler attempted for this run.
  retryCount: { type: Number, default: 0 },
  // Mongo-backed overlap lock (see jobs/scheduler.js). A run claims the
  // lock by inserting its SyncJob with lockOwner set; the partial unique
  // index below makes that claim atomic across processes — a second
  // process that tries to claim the same schedule while it is running gets
  // a duplicate-key error and skips. lockExpiresAt bounds a crashed run:
  // the scheduler reaps expired locks before claiming.
  lockOwner: { type: String },
  lockExpiresAt: { type: Date },
  meta: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
syncJobSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });
syncJobSchema.index(
  { workspaceId: 1, 'meta.schedule': 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'running', 'meta.schedule': { $exists: true } },
    name: 'scheduler_running_lock',
  },
);
export default mongoose.model('SyncJob', syncJobSchema);
