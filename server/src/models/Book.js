import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const bookSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 500 },
  subtitle: { type: String, trim: true },
  author: { type: String, trim: true },
  asin: { type: String, trim: true, uppercase: true, index: true },
  format: { type: String, enum: ['ebook', 'paperback', 'hardcover', 'audiobook', 'other'], default: 'ebook' },
  language: { type: String, default: 'en' },
  marketplace: { type: String, default: 'amazon.com' },
  status: { type: String, enum: ['Research', 'Idea', 'Planning', 'Writing', 'Editing', 'Design', 'Ready', 'Published', 'Advertising', 'Scaling', 'Archived'], default: 'Research' },
  publishedAt: { type: Date },
  price: { type: D },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
  royaltyRate: { type: Number, min: 0, max: 1 },
  categories: [{ type: String, trim: true }],
  keywords: [{ type: String, trim: true }],
  nicheId: { type: Schema.Types.ObjectId, ref: 'Niche' },
  description: { type: String },
  coverUrl: { type: String, trim: true },
  pageCount: { type: Number, min: 0 },
}, { timestamps: true });
bookSchema.index({ workspaceId: 1, asin: 1 }, { unique: true, sparse: true });
bookSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });
bookSchema.index({ workspaceId: 1, title: 'text', author: 'text' });
export default mongoose.model('Book', bookSchema);
