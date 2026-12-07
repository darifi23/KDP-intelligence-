import mongoose from 'mongoose';
const { Schema } = mongoose;
const trendSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  name: { type: String, required: true, trim: true },
  niche: { type: String, trim: true },
  marketplace: { type: String, default: 'amazon.com' },
  category: { type: String, trim: true },
  source: { type: String, enum: ['amazon', 'google-trends', 'manual', 'ai'], default: 'manual' },
  score: { type: Number, min: 0, max: 100 },
  status: { type: String, enum: ['rising', 'stable', 'falling', 'opportunity', 'watching'], default: 'watching' },
}, { timestamps: true });
trendSchema.index({ workspaceId: 1, name: 1, marketplace: 1 }, { unique: true });
trendSchema.index({ workspaceId: 1, status: 1, score: -1 });
export default mongoose.model('Trend', trendSchema);
