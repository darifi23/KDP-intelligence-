import express from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import { authCookieOptions } from '../middleware/auth.js';
import * as authService from '../services/authService.js';

const router = express.Router();
const registerSchema = z.object({ name: z.string().min(1).max(120), email: z.string().email(), password: z.string().min(8).max(128), workspaceName: z.string().max(120).optional() });
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

router.post('/register', authLimiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const result = await authService.register(req.body);
  res.cookie('kdp_token', result.token, authCookieOptions());
  return sendSuccess(res, { user: result.user, workspace: result.workspace }, 201);
}));
router.post('/login', authLimiter, validate(loginSchema), asyncHandler(async (req, res) => {
  const result = await authService.login(req.body);
  res.cookie('kdp_token', result.token, authCookieOptions());
  return sendSuccess(res, { user: result.user, workspaceId: result.workspaceId });
}));
router.post('/logout', requireAuth, asyncHandler(async (req, res) => {
  res.clearCookie('kdp_token', { ...authCookieOptions(), maxAge: 0 });
  return sendSuccess(res, { loggedOut: true });
}));
router.post('/forgot-password', authLimiter, asyncHandler(async (_req, res) => {
  // No email provider is configured in this release, so password reset is not available yet.
  return res.status(501).json({ success: false, data: null, meta: null, error: { message: 'Password reset is not configured yet — no email provider is set up. Contact the workspace owner to reset your password.', code: 'NOT_CONFIGURED' } });
}));
router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const result = await authService.getMe(req.user.id);
  return sendSuccess(res, result);
}));
export default router;
