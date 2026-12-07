import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const keywordTargetSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', required: true, index: true },
  adGroupId: { type: Schema.Types.ObjectId, ref: 'AdGroup', index: true },
  keywordId: { type: String, trim: true },
  text: { type: String, required: true, trim: true, lowercase: true },
  matchType: { type: String, enum: ['exact', 'phrase', 'broad', 'auto'], default: 'exact' },
  status: { type: String, enum: ['enabled', 'paused', 'archived'], default: 'enabled' },
  bid: { type: D },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
}, { timestamps: true });
keywordTargetSchema.index({ workspaceId: 1, campaignId: 1, text: 1, matchType: 1 }, { unique: true, sparse: true });
export default mongoose.model('KeywordTarget', keywordTargetSchema);
