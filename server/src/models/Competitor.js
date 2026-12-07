import mongoose from 'mongoose';
const { Schema } = mongoose;
const competitorSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  asin: { type: String, required: true, trim: true, uppercase: true },
  title: { type: String, trim: true },
  author: { type: String, trim: true },
  marketplace: { type: String, default: 'amazon.com' },
  nicheId: { type: Schema.Types.ObjectId, ref: 'Niche' },
  bookId: { type: Schema.Types.ObjectId, ref: 'Book' },
  notes: { type: String },
}, { timestamps: true });
competitorSchema.index({ workspaceId: 1, asin: 1, marketplace: 1 }, { unique: true });
export default mongoose.model('Competitor', competitorSchema);
