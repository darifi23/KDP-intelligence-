import mongoose from 'mongoose';
const { Schema } = mongoose;
// Global reference catalog of Amazon marketplaces — not workspace-owned.
const marketplaceSchema = new Schema({
  code: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  domain: { type: String, required: true, trim: true },
  currency: { type: String, required: true, uppercase: true, trim: true },
  locale: { type: String, trim: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });
export default mongoose.model('Marketplace', marketplaceSchema);
