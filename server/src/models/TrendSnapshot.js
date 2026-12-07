import mongoose from 'mongoose';
const { Schema } = mongoose;
const trendSnapshotSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  trendId: { type: Schema.Types.ObjectId, ref: 'Trend', required: true, index: true },
  date: { type: Date, required: true, index: true },
  score: { type: Number, min: 0, max: 100 },
  searchVolume: { type: Number },
  rank: { type: Number },
  meta: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
trendSnapshotSchema.index({ workspaceId: 1, trendId: 1, date: 1 }, { unique: true });
export default mongoose.model('TrendSnapshot', trendSnapshotSchema);
