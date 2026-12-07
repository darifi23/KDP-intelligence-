import mongoose from 'mongoose';
const { Schema } = mongoose;
const membershipSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  role: { type: String, enum: ['owner', 'admin', 'member', 'viewer'], default: 'member' },
  invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
membershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
export default mongoose.model('Membership', membershipSchema);
