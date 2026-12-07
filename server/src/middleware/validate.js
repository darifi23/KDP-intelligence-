import { sendError } from '../utils/ApiResponse.js';
// validate(schema, source='body') — Zod schema; replaces req[source] with parsed data.
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((i) => `${i.path.join('.') || source}: ${i.message}`);
      return sendError(res, 400, 'Validation failed', 'VALIDATION_ERROR', details);
    }
    req[source] = result.data;
    next();
  };
}
export default validate;
