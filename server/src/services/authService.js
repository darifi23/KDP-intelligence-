import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Workspace from '../models/Workspace.js';
import Membership from '../models/Membership.js';
import { ApiError } from '../utils/errors.js';
import { signToken } from '../middleware/auth.js';
import { logAudit } from './auditService.js';

function slugify(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
}
export function publicUser(user) {
  return { id: String(user._id), name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
}
export async function register({ name, email, password, workspaceName }) {
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) throw ApiError.conflict('An account with this email already exists', 'EMAIL_TAKEN');
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({ name, email: email.toLowerCase(), passwordHash });
  const workspace = await Workspace.create({ name: workspaceName || `${name}'s Workspace`, slug: slugify(workspaceName || name), ownerId: user._id });
  await Membership.create({ workspaceId: workspace._id, userId: user._id, role: 'owner' });
  await logAudit({ workspaceId: workspace._id, userId: user._id, action: 'auth.register', entity: 'User', entityId: String(user._id) });
  return { user: publicUser(user), workspace: { id: String(workspace._id), name: workspace.name, slug: workspace.slug }, token: signToken(user._id) };
}
export async function login({ email, password }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  if (!user) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  if (user.status !== 'active') throw ApiError.unauthorized('Account is suspended', 'ACCOUNT_SUSPENDED');
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  user.lastLoginAt = new Date();
  await user.save();
  const membership = await Membership.findOne({ userId: user._id }).sort({ createdAt: 1 }).lean();
  return { user: publicUser(user), workspaceId: membership ? String(membership.workspaceId) : null, token: signToken(user._id) };
}
export async function getMe(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found');
  const memberships = await Membership.find({ userId }).populate('workspaceId', 'name slug plan').lean();
  return { user: publicUser(user), workspaces: memberships.map((m) => ({ id: String(m.workspaceId?._id || m.workspaceId), name: m.workspaceId?.name, slug: m.workspaceId?.slug, plan: m.workspaceId?.plan, role: m.role })) };
}
export default { register, login, getMe, publicUser };
