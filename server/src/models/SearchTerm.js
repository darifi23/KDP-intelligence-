import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const searchTermSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', index: true },
  adGroupId: { type: Schema.Types.ObjectId, ref: 'AdGroup' },
  term: { type: String, required: true, trim: true, lowercase: true },
  date: { type: Date, required: true, index: true },
  marketplace: { type: String, default: 'amazon.com' },
  impressions: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  spend: { type: D },
  sales: { type: D },
  orders: { type: Number, default: 0 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
}, { timestamps: true });
searchTermSchema.index({ workspaceId: 1, term: 1, date: -1 });
searchTermSchema.index({ workspaceId: 1, campaignId: 1, date: -1 });
export default mongoose.model('SearchTerm', searchTermSchema);
