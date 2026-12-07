import AuditLog from '../models/AuditLog.js';
export async function logAudit({ workspaceId, userId, action, entity, entityId, details, ip }) {
  try {
    return await AuditLog.create({ workspaceId, userId, action, entity, entityId, details: details || {}, ip });
  } catch { return null; } // audit must never break the main request
}
export async function listAuditLogs(workspaceId, { page = 1, limit = 20 } = {}) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    AuditLog.find({ workspaceId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments({ workspaceId }),
  ]);
  return { items, total };
}
export default { logAudit, listAuditLogs };
