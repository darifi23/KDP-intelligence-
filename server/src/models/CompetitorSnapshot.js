import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const competitorSnapshotSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  competitorId: { type: Schema.Types.ObjectId, ref: 'Competitor', required: true, index: true },
  date: { type: Date, required: true, index: true },
  price: { type: D },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  bsr: { type: Number },
  category: { type: String, trim: true },
  reviewsCount: { type: Number },
  rating: { type: Number, min: 0, max: 5 },
  estimatedSales: { type: Number },
}, { timestamps: true });
competitorSnapshotSchema.index({ workspaceId: 1, competitorId: 1, date: 1 }, { unique: true });
export default mongoose.model('CompetitorSnapshot', competitorSnapshotSchema);
