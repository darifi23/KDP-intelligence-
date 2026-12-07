import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const kenpRecordSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  bookId: { type: Schema.Types.ObjectId, ref: 'Book', index: true },
  asin: { type: String, trim: true, uppercase: true, index: true },
  marketplace: { type: String, required: true, default: 'amazon.com', index: true },
  date: { type: Date, required: true, index: true },
  kenpPages: { type: Number, required: true, default: 0 },
  estimatedRoyalty: { type: D },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  originalCurrency: { type: String, uppercase: true, trim: true },
  originalAmount: { type: D },
  source: { type: String, enum: ['kdp-report', 'csv-import', 'manual'], default: 'kdp-report' },
  importJobId: { type: Schema.Types.ObjectId, ref: 'ImportJob' },
}, { timestamps: true });
kenpRecordSchema.index({ workspaceId: 1, asin: 1, marketplace: 1, date: 1 }, { unique: true, sparse: true });
export default mongoose.model('KenpRecord', kenpRecordSchema);
