import mongoose from 'mongoose';
const { Schema } = mongoose;
const bookIdentifierSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  bookId: { type: Schema.Types.ObjectId, ref: 'Book', required: true, index: true },
  type: { type: String, enum: ['ASIN', 'ISBN10', 'ISBN13', 'KDP_ID'], required: true },
  value: { type: String, required: true, trim: true },
  marketplace: { type: String, default: 'amazon.com' },
}, { timestamps: true });
bookIdentifierSchema.index({ workspaceId: 1, bookId: 1, type: 1, value: 1 }, { unique: true });
export default mongoose.model('BookIdentifier', bookIdentifierSchema);
