import { sendError } from '../utils/ApiResponse.js';
import logger from '../utils/logger.js';

// Centralized error handler — must be registered last in app.js.
export function errorHandler(err, req, res, _next) {
  if (res.headersSent) return;
  // Mongoose validation / cast / duplicate-key errors -> 400/409
  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => e.message);
    return sendError(res, 400, 'Validation failed', 'VALIDATION_ERROR', details);
  }
  if (err?.name === 'CastError') return sendError(res, 400, `Invalid id: ${err.value}`, 'INVALID_ID');
  if (err?.code === 11000) {
    return sendError(res, 409, 'Duplicate record — a record with these unique fields already exists', 'DUPLICATE_KEY');
  }
  if (err?.name === 'ZodError') {
    return sendError(res, 400, 'Validation failed', 'VALIDATION_ERROR', err.issues?.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const status = err?.status && Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) logger.error('Unhandled error', { message: err?.message, stack: err?.stack, path: req.path });
  return sendError(res, status, status >= 500 ? 'Internal server error' : (err.message || 'Error'), err.code || (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR'), err.details);
}
export function notFoundHandler(req, res) {
  return sendError(res, 404, `Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND');
}
export default errorHandler;
