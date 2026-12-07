import mongoose from 'mongoose';
const { Schema } = mongoose;
const D = Schema.Types.Decimal128;
const adGroupSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', required: true, index: true },
  adGroupId: { type: String, trim: true },
  name: { type: String, required: true, trim: true },
  status: { type: String, enum: ['enabled', 'paused', 'archived'], default: 'enabled' },
  defaultBid: { type: D },
  currency: { type: String, default: 'USD', uppercase: true, trim: true },
}, { timestamps: true });
adGroupSchema.index({ workspaceId: 1, campaignId: 1, adGroupId: 1 }, { unique: true, sparse: true });
export default mongoose.model('AdGroup', adGroupSchema);
