import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const expenseSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  bookId: { type: Schema.Types.ObjectId, ref: 'Book', index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign' },
  date: { type: Date, required: true, index: true },
  category: { type: String, enum: ['ads', 'cover', 'editing', 'formatting', 'tools', 'tax', 'other'], required: true },
  description: { type: String, trim: true },
  amount: { type: D, required: true },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  originalCurrency: { type: String, uppercase: true, trim: true },
  originalAmount: { type: D },
  recurring: { type: Boolean, default: false },
}, { timestamps: true });
expenseSchema.index({ workspaceId: 1, date: -1, category: 1 });
export default mongoose.model('Expense', expenseSchema);
