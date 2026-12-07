import mongoose from 'mongoose';
const { Schema } = mongoose;
const adProfileSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  integrationId: { type: Schema.Types.ObjectId, ref: 'Integration' },
  profileId: { type: String, required: true, trim: true },
  marketplace: { type: String, required: true, default: 'amazon.com' },
  countryCode: { type: String, uppercase: true, trim: true },
  accountName: { type: String, trim: true },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
adProfileSchema.index({ workspaceId: 1, profileId: 1, marketplace: 1 }, { unique: true });
export default mongoose.model('AdProfile', adProfileSchema);
