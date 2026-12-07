import bcrypt from 'bcryptjs';
import { randomBytes, createHash } from 'node:crypto';
import User from '../models/User.js';
import Workspace from '../models/Workspace.js';
import Membership from '../models/Membership.js';
import { ApiError } from '../utils/errors.js';
import { signToken } from '../middleware/auth.js';
import { logAudit } from './auditService.js';
import { env } from '../config/env.js';
import logger from '../utils/logger.js';

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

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

/**
 * Request a password reset. Generates a crypto-random token, stores ONLY
 * its SHA-256 hash + a 1h expiry on the user, and always returns the same
 * generic message — it never reveals whether the email exists.
 * There is no email provider in this release, so in NON-PRODUCTION only
 * the reset URL is also returned (and logged, clearly labelled dev-only)
 * so the flow can be used and tested. In production no token ever leaves
 * the server in a response or a log.
 */
export async function forgotPassword(email) {
  const normalized = String(email ?? '').toLowerCase().trim();
  const user = normalized ? await User.findOne({ email: normalized }) : null;
  let devResetUrl = null;
  if (user) {
    const token = randomBytes(32).toString('hex');
    user.resetPasswordTokenHash = createHash('sha256').update(token).digest('hex');
    user.resetPasswordExpires = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    await user.save();
    if (env.NODE_ENV !== 'production') {
      devResetUrl = `${env.CLIENT_URL}/reset-password?token=${token}`;
      logger.info(`[auth] DEV-ONLY password reset link (no email provider configured — this link is returned/logged ONLY outside production): ${devResetUrl}`);
    }
  }
  return {
    message: 'If an account exists for that email, a password reset link has been sent.',
    ...(devResetUrl ? { devResetUrl, devOnly: true } : {}),
  };
}

/**
 * Complete a password reset: verify the token hash + expiry, set the new
 * password, and clear the token (single-use). Throws a generic error for
 * an invalid or expired token — it does not say which.
 */
export async function resetPassword({ token, newPassword }) {
  if (!token || typeof token !== 'string') throw ApiError.badRequest('Reset token is required', 'TOKEN_REQUIRED');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const user = await User.findOne({
    resetPasswordTokenHash: tokenHash,
    resetPasswordExpires: { $gt: new Date() },
  });
  if (!user) throw ApiError.badRequest('Reset link is invalid or has expired. Request a new one.', 'INVALID_TOKEN');
  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.resetPasswordTokenHash = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();
  const membership = await Membership.findOne({ userId: user._id }).sort({ createdAt: 1 }).lean();
  await logAudit({
    workspaceId: membership?.workspaceId ?? null,
    userId: user._id,
    action: 'auth.reset-password',
    entity: 'User',
    entityId: String(user._id),
  }).catch(() => {});
  return { message: 'Password has been reset. You can now sign in with your new password.' };
}
export default { register, login, getMe, publicUser, forgotPassword, resetPassword };
