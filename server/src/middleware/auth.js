import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from '../utils/errors.js';
import User from '../models/User.js';
import Membership from '../models/Membership.js';

function tokenFromRequest(req) {
  if (req.cookies?.[env.JWT_COOKIE_NAME]) return req.cookies[env.JWT_COOKIE_NAME];
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  return null;
}

export async function requireAuth(req, _res, next) {
  try {
    const token = tokenFromRequest(req);
    if (!token) throw ApiError.unauthorized('Authentication required', 'NO_TOKEN');
    let payload;
    try { payload = jwt.verify(token, env.JWT_SECRET); }
    catch { throw ApiError.unauthorized('Invalid or expired token', 'INVALID_TOKEN'); }
    const user = await User.findById(payload.sub).select('_id name email role status').lean();
    if (!user || user.status !== 'active') throw ApiError.unauthorized('Account not found or inactive', 'USER_INACTIVE');
    req.user = { id: String(user._id), name: user.name, email: user.email, role: user.role };
    next();
  } catch (err) { next(err); }
}

// Role check — `role` here is the workspace membership role (owner/admin/member/viewer).
// Pass e.g. requireRole('owner','admin').
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.membership) return next(ApiError.forbidden('Workspace membership required', 'NO_WORKSPACE'));
    if (!roles.includes(req.membership.role)) {
      return next(ApiError.forbidden(`Requires role: ${roles.join(' or ')}`, 'INSUFFICIENT_ROLE'));
    }
    next();
  };
}

// Resolve the workspace for the request and verify membership.
// Workspace id may come from header x-workspace-id, query ?workspaceId=, or body.workspaceId.
// If none is supplied, the user's earliest workspace is used (single-workspace users).
export async function workspaceScope(req, _res, next) {
  try {
    if (!req.user) throw ApiError.unauthorized('Authentication required');
    const requested = req.headers['x-workspace-id'] || req.query?.workspaceId || req.body?.workspaceId;
    let membership;
    if (requested) {
      membership = await Membership.findOne({ workspaceId: requested, userId: req.user.id }).lean();
      if (!membership) throw ApiError.forbidden('You are not a member of this workspace', 'NOT_A_MEMBER');
    } else {
      membership = await Membership.findOne({ userId: req.user.id }).sort({ createdAt: 1 }).lean();
      if (!membership) throw ApiError.forbidden('No workspace found for this account', 'NO_WORKSPACE');
    }
    req.workspaceId = String(membership.workspaceId);
    req.membership = { role: membership.role, workspaceId: req.workspaceId };
    next();
  } catch (err) { next(err); }
}

export function signToken(userId) {
  return jwt.sign({ sub: String(userId) }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
}
export function cookieName() {
  return env.JWT_COOKIE_NAME;
}
export function authCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}
export default { requireAuth, requireRole, workspaceScope, signToken, authCookieOptions };
