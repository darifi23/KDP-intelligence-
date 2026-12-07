import Workspace from '../models/Workspace.js';
import Membership from '../models/Membership.js';
import { ApiError } from '../utils/errors.js';
export async function getWorkspace(workspaceId, userId) {
  const membership = await Membership.findOne({ workspaceId, userId }).lean();
  if (!membership) throw ApiError.forbidden('Not a member of this workspace');
  const ws = await Workspace.findById(workspaceId).lean();
  if (!ws) throw ApiError.notFound('Workspace not found');
  return { ...ws, id: String(ws._id), role: membership.role };
}
export async function updateWorkspace(workspaceId, userId, patch) {
  const membership = await Membership.findOne({ workspaceId, userId }).lean();
  if (!membership || !['owner', 'admin'].includes(membership.role)) throw ApiError.forbidden('Only workspace owners/admins can update settings');
  const ws = await Workspace.findByIdAndUpdate(workspaceId, patch, { new: true, runValidators: true }).lean();
  if (!ws) throw ApiError.notFound('Workspace not found');
  return ws;
}
export async function listMembers(workspaceId) {
  return Membership.find({ workspaceId }).populate('userId', 'name email').sort({ createdAt: 1 }).lean();
}
export default { getWorkspace, updateWorkspace, listMembers };
