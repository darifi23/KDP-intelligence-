import rateLimit from 'express-rate-limit';
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 600,
  standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, data: null, meta: null, error: { message: 'Too many requests, please try again later', code: 'RATE_LIMITED' } },
});
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20,
  standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, data: null, meta: null, error: { message: 'Too many login attempts, please try again later', code: 'RATE_LIMITED' } },
});
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30,
  standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, data: null, meta: null, error: { message: 'Too many uploads, please try again later', code: 'RATE_LIMITED' } },
});
export default { apiLimiter, authLimiter, uploadLimiter };
