import mongoose from 'mongoose';
const { Schema } = mongoose;
const workspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  plan: { type: String, enum: ['free', 'pro', 'scale'], default: 'free' },
  defaultCurrency: { type: String, default: 'USD', uppercase: true, trim: true },
  defaultMarketplace: { type: String, default: 'amazon.com' },
  settings: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true });
workspaceSchema.index({ ownerId: 1, createdAt: -1 });
export default mongoose.model('Workspace', workspaceSchema);
