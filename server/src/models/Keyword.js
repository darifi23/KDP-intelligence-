import mongoose from 'mongoose';
const { Schema } = mongoose;
const keywordSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  text: { type: String, required: true, trim: true, lowercase: true },
  marketplace: { type: String, default: 'amazon.com' },
  searchVolume: { type: Number },
  competition: { type: String, enum: ['low', 'medium', 'high', 'unknown'], default: 'unknown' },
  relevanceScore: { type: Number, min: 0, max: 100 },
  nicheId: { type: Schema.Types.ObjectId, ref: 'Niche' },
  source: { type: String, enum: ['amazon', 'manual', 'ai', 'import'], default: 'manual' },
}, { timestamps: true });
keywordSchema.index({ workspaceId: 1, text: 1, marketplace: 1 }, { unique: true });
keywordSchema.index({ workspaceId: 1, searchVolume: -1 });
export default mongoose.model('Keyword', keywordSchema);
