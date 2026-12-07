import multer from 'multer';
import { env } from '../config/env.js';
import { ApiError } from '../utils/errors.js';

const ALLOWED_MIME = [
  'text/csv', 'application/csv', 'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
const ALLOWED_EXT = ['.csv', '.xlsx', '.xls'];

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const name = (file.originalname || '').toLowerCase();
    const extOk = ALLOWED_EXT.some((ext) => name.endsWith(ext));
    const mimeOk = ALLOWED_MIME.includes(file.mimetype);
    if (extOk || mimeOk) return cb(null, true);
    return cb(ApiError.badRequest('Only CSV and Excel (.csv, .xls, .xlsx) files are accepted', 'INVALID_FILE_TYPE'));
  },
});
export const singleUpload = upload.single('file');
export default upload;
