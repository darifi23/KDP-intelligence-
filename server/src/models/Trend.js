import mongoose from 'mongoose';
const { Schema } = mongoose;

const historicalInterestSchema = new Schema({
  date: { type: Date, required: true },
  value: { type: Number, min: 0, max: 100 },
}, { _id: false });

const trendSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  // `name` is the stored topic (kept for backwards compatibility with the
  // import pipeline and existing queries); `topic` mirrors it.
  name: { type: String, required: true, trim: true },
  topic: { type: String, trim: true },
  description: { type: String, trim: true },
  country: { type: String, trim: true, uppercase: true },
  niche: { type: String, trim: true },
  marketplace: { type: String, default: 'amazon.com' },
  category: { type: String, trim: true },
  source: { type: String, enum: ['amazon', 'google-trends', 'reddit', 'manual', 'ai'], default: 'manual' },
  sourceUrl: { type: String, trim: true },
  collectionDate: { type: Date, default: () => new Date() },
  historicalInterest: { type: [historicalInterestSchema], default: [] },
  growthRate: { type: Number },
  direction: { type: String, enum: ['rising', 'declining', 'stable'], default: 'stable' },
  seasonality: { type: String, enum: ['seasonal', 'evergreen', 'unknown'], default: 'unknown' },
  publishingRelevance: { type: Number, min: 0, max: 100 },
  competitionIndicators: { type: Schema.Types.Mixed, default: {} },
  aiOpportunityScore: { type: Number, min: 0, max: 100 },
  scoreExplanation: { type: String, trim: true },
  // `score` is kept as a mirror of `aiOpportunityScore` so existing
  // queries/sorts keep working.
  score: { type: Number, min: 0, max: 100 },
  status: { type: String, enum: ['rising', 'stable', 'falling', 'opportunity', 'watching'], default: 'watching' },
}, { timestamps: true });

// Keep `topic`/`name` and `score`/`aiOpportunityScore` mirrored so callers
// can use either field and both stay populated in the database.
trendSchema.pre('validate', function mirrorAliases(next) {
  if (this.topic && !this.name) this.name = this.topic;
  if (this.name && !this.topic) this.topic = this.name;
  if (this.aiOpportunityScore != null && this.score == null) this.score = this.aiOpportunityScore;
  if (this.score != null && this.aiOpportunityScore == null) this.aiOpportunityScore = this.score;
  next();
});

trendSchema.index({ workspaceId: 1, name: 1, marketplace: 1 }, { unique: true });
trendSchema.index({ workspaceId: 1, status: 1, score: -1 });
trendSchema.index({ workspaceId: 1, topic: 1, country: 1, source: 1 });
trendSchema.index({ workspaceId: 1, collectionDate: -1 });
export default mongoose.model('Trend', trendSchema);
