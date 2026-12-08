import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const adDailyMetricSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', index: true },
  adGroupId: { type: Schema.Types.ObjectId, ref: 'AdGroup' },
  keywordTargetId: { type: Schema.Types.ObjectId, ref: 'KeywordTarget' },
  date: { type: Date, required: true, index: true },
  marketplace: { type: String, default: 'amazon.com' },
  impressions: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  spend: { type: D },
  sales: { type: D },
  orders: { type: Number, default: 0 },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  originalCurrency: { type: String, uppercase: true, trim: true },
  originalAmount: { type: D },
}, { timestamps: true });
adDailyMetricSchema.index({ workspaceId: 1, campaignId: 1, marketplace: 1, date: 1 }, { unique: true, sparse: true });
// NOTE: marketplace is part of the unique index. The same campaign on two
// marketplaces on the same day is two different facts — without it, a
// second marketplace's metrics silently overwrote/collapsed into the
// first. If a production database still has the old index (without
// marketplace), drop it in Atlas (see docs/AUDIT_REPORT.md).
adDailyMetricSchema.index({ workspaceId: 1, date: -1, marketplace: 1 });
export default mongoose.model('AdDailyMetric', adDailyMetricSchema);
