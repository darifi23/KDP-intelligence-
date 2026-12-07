import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const campaignSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  adProfileId: { type: Schema.Types.ObjectId, ref: 'AdProfile' },
  campaignId: { type: String, trim: true },
  name: { type: String, required: true, trim: true },
  marketplace: { type: String, required: true, default: 'amazon.com', index: true },
  type: { type: String, enum: ['sponsored-products', 'sponsored-brands', 'sponsored-display', 'other'], default: 'sponsored-products' },
  targetingType: { type: String, enum: ['auto', 'manual', 'unknown'], default: 'unknown' },
  status: { type: String, enum: ['enabled', 'paused', 'archived'], default: 'enabled' },
  dailyBudget: { type: D },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  startDate: { type: Date },
  endDate: { type: Date },
  bookId: { type: Schema.Types.ObjectId, ref: 'Book' },
}, { timestamps: true });
campaignSchema.index({ workspaceId: 1, campaignId: 1, marketplace: 1 }, { unique: true, sparse: true });
campaignSchema.index({ workspaceId: 1, marketplace: 1, status: 1 });
export default mongoose.model('Campaign', campaignSchema);
