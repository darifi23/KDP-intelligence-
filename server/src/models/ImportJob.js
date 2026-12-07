import mongoose from 'mongoose';
const { Schema } = mongoose;
const importJobSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['sales', 'royalties', 'kenp', 'advertising', 'expenses'], required: true },
  fileName: { type: String, required: true },
  fileSize: { type: Number },
  mimeType: { type: String },
  marketplace: { type: String, default: 'amazon.com' },
  status: { type: String, enum: ['queued', 'processing', 'completed', 'failed', 'partial'], default: 'queued' },
  totalRows: { type: Number, default: 0 },
  importedRows: { type: Number, default: 0 },
  skippedRows: { type: Number, default: 0 },
  errorRows: { type: Number, default: 0 },
  errors: [{ type: String }],
  message: { type: String },
}, { timestamps: true, suppressReservedKeysWarning: true });
importJobSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });
export default mongoose.model('ImportJob', importJobSchema);
