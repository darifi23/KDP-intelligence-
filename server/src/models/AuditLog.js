import mongoose from 'mongoose';
const { Schema } = mongoose;
const auditLogSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  action: { type: String, required: true, trim: true },
  entity: { type: String, trim: true },
  entityId: { type: String, trim: true },
  details: { type: Schema.Types.Mixed, default: {} },
  ip: { type: String, trim: true },
}, { timestamps: true });
auditLogSchema.index({ workspaceId: 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
export default mongoose.model('AuditLog', auditLogSchema);
