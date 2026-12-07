import mongoose from 'mongoose';
const { Schema } = mongoose;

/**
 * KeywordDailyMetric — one row per keyword + marketplace + calendar day.
 * Daily demand/competition observations for a tracked keyword (from live
 * trend fetches, imports, or manual entry). History is append-only per day:
 * re-recording the same day updates that day's row instead of duplicating
 * it (unique compound index + upsert in keywordsService).
 */
const keywordDailyMetricSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  keyword: { type: String, required: true, trim: true, lowercase: true },
  marketplace: { type: String, default: 'amazon.com' },
  date: { type: Date, required: true },
  demandEstimate: { type: Number, min: 0 },
  competition: { type: String, enum: ['low', 'medium', 'high', 'unknown'], default: 'unknown' },
  trendDirection: { type: String, enum: ['rising', 'declining', 'stable'], default: 'stable' },
  source: { type: String, enum: ['amazon', 'google-trends', 'reddit', 'manual', 'ai', 'import'], default: 'manual' },
  confidence: { type: String, enum: ['high', 'medium', 'low'], default: 'low' },
}, { timestamps: true });

keywordDailyMetricSchema.index(
  { workspaceId: 1, keyword: 1, marketplace: 1, date: 1 },
  { unique: true },
);
keywordDailyMetricSchema.index({ workspaceId: 1, keyword: 1, date: -1 });

export default mongoose.model('KeywordDailyMetric', keywordDailyMetricSchema);
