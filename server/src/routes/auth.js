import express from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import { authCookieOptions, cookieName } from '../middleware/auth.js';
import * as authService from '../services/authService.js';

const router = express.Router();
const registerSchema = z.object({ name: z.string().min(1).max(120), email: z.string().email(), password: z.string().min(8).max(128), workspaceName: z.string().max(120).optional() });
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const forgotSchema = z.object({ email: z.string().email() });
const resetSchema = z.object({ token: z.string().min(1), newPassword: z.string().min(8).max(128) });

router.post('/register', authLimiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const result = await authService.register(req.body);
  res.cookie(cookieName(), result.token, authCookieOptions());
  return sendSuccess(res, { user: result.user, workspace: result.workspace }, 201);
}));
router.post('/login', authLimiter, validate(loginSchema), asyncHandler(async (req, res) => {
  const result = await authService.login(req.body);
  res.cookie(cookieName(), result.token, authCookieOptions());
  return sendSuccess(res, { user: result.user, workspaceId: result.workspaceId });
}));
router.post('/logout', requireAuth, asyncHandler(async (req, res) => {
  res.clearCookie(cookieName(), { ...authCookieOptions(), maxAge: 0 });
  return sendSuccess(res, { loggedOut: true });
}));
router.post('/forgot-password', authLimiter, validate(forgotSchema), asyncHandler(async (req, res) => {
  // Real token-based reset (see services/authService.js forgotPassword):
  // always returns the same generic message, never reveals whether the
  // email exists. No email provider is configured, so in non-production
  // only the reset URL is also returned (dev-only, clearly labelled).
  const result = await authService.forgotPassword(req.body.email);
  return sendSuccess(res, result);
}));
router.post('/reset-password', authLimiter, validate(resetSchema), asyncHandler(async (req, res) => {
  const result = await authService.resetPassword(req.body);
  return sendSuccess(res, result);
}));
router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const result = await authService.getMe(req.user.id);
  return sendSuccess(res, result);
}));
export default router;
