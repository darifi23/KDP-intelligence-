import mongoose from 'mongoose';
const { Schema } = mongoose;
const notificationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  type: { type: String, enum: ['sync', 'insight', 'import', 'billing', 'system'], required: true },
  title: { type: String, required: true, trim: true },
  message: { type: String, required: true },
  read: { type: Boolean, default: false },
  link: { type: String, trim: true },
}, { timestamps: true });
notificationSchema.index({ workspaceId: 1, userId: 1, read: 1, createdAt: -1 });
export default mongoose.model('Notification', notificationSchema);
