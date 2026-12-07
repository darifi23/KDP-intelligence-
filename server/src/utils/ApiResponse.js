// Consistent response shape: { success, data, meta, error }
export function sendSuccess(res, data, status = 200, meta = undefined) {
  const body = { success: true, data: data ?? null, meta: meta ?? null, error: null };
  return res.status(status).json(body);
}
export function sendError(res, status, message, code = undefined, details = undefined) {
  return res.status(status).json({
    success: false,
    data: null,
    meta: null,
    error: { message, code: code || 'ERROR', ...(details ? { details } : {}) },
  });
}
export default { sendSuccess, sendError };
