import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const royaltyRecordSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  bookId: { type: Schema.Types.ObjectId, ref: 'Book', index: true },
  asin: { type: String, trim: true, uppercase: true, index: true },
  marketplace: { type: String, required: true, default: 'amazon.com', index: true },
  periodStart: { type: Date, required: true },
  periodEnd: { type: Date, required: true },
  date: { type: Date, required: true, index: true },
  units: { type: Number, default: 0 },
  royalty: { type: D, required: true },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  originalCurrency: { type: String, uppercase: true, trim: true },
  originalAmount: { type: D },
  status: { type: String, enum: ['estimated', 'finalized', 'paid'], default: 'estimated' },
  source: { type: String, enum: ['kdp-report', 'csv-import', 'manual'], default: 'kdp-report' },
  importJobId: { type: Schema.Types.ObjectId, ref: 'ImportJob' },
}, { timestamps: true });
royaltyRecordSchema.index({ workspaceId: 1, asin: 1, marketplace: 1, date: 1, status: 1 }, { unique: true, sparse: true });
royaltyRecordSchema.index({ workspaceId: 1, marketplace: 1, date: -1 });
export default mongoose.model('RoyaltyRecord', royaltyRecordSchema);
