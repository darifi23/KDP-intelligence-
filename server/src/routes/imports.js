import express from 'express';
import { requireAuth, workspaceScope, requireRole } from '../middleware/auth.js';
import { singleUpload } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimit.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler, ApiError } from '../utils/errors.js';
import ImportJob from '../models/ImportJob.js';
import { createImport, reprocessImport } from '../services/importService.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';
import { logAudit } from '../services/auditService.js';

const router = express.Router();
router.use(requireAuth, workspaceScope);
// POST /imports/upload — accepts the file and runs it through the import
// pipeline (see services/importService.js), which parses, validates,
// dedupes and persists the rows, and records the ImportJob honestly:
// invalid rows are listed on the job, never silently dropped.
const KIND_TO_REPORT_TYPE = { sales: 'kdp-sales', royalties: 'kdp-royalty', royalty: 'kdp-royalty', kenp: 'kdp-kenp', advertising: 'ads-campaign', ads: 'ads-campaign', expenses: 'expenses' };
async function handleUpload(req, res) {
  const kind = req.query.kind || req.body?.kind;
  if (!['sales', 'royalties', 'royalty', 'kenp', 'advertising', 'ads', 'expenses'].includes(kind)) {
    throw ApiError.badRequest('Query param "kind" must be one of: sales, royalties, kenp, advertising, expenses', 'INVALID_KIND');
  }
  if (!req.file) throw ApiError.badRequest('No file uploaded — send a CSV or Excel file as the "file" field', 'NO_FILE');
  const result = await createImport({ file: req.file.buffer, fileName: req.file.originalname, reportType: KIND_TO_REPORT_TYPE[kind], userId: req.user.id, workspaceId: req.workspaceId });
  await logAudit({ workspaceId: req.workspaceId, userId: req.user.id, action: 'import.upload', entity: 'ImportJob', entityId: String(result.importJobId || ''), details: { fileName: req.file.originalname, kind, reportType: result.reportType, inserted: result.insertedCount } });
  const job = result.importJobId ? await ImportJob.findOne({ _id: result.importJobId, workspaceId: req.workspaceId }).lean() : null;
  return sendSuccess(res, { ...(job || {}), importJobId: result.importJobId, reportType: result.reportType, insertedCount: result.insertedCount, skippedCount: result.skippedCount, message: job?.message || result.message || 'Import complete.' }, 202);
}
router.post('/upload', uploadLimiter, requireRole('owner', 'admin', 'member'), (req, res, next) => {
  singleUpload(req, res, (err) => {
    if (err) return next(err);
    next();
  });
}, asyncHandler(handleUpload));
router.post('/', uploadLimiter, requireRole('owner', 'admin', 'member'), (req, res, next) => {
  singleUpload(req, res, (err) => {
    if (err) return next(err);
    next();
  });
}, asyncHandler(handleUpload));
router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.kind) filter.kind = req.query.kind;
  const [items, total] = await Promise.all([
    ImportJob.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ImportJob.countDocuments(filter),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
router.delete('/:id', asyncHandler(async (req, res) => {
  const job = await ImportJob.findOneAndDelete({ _id: req.params.id, workspaceId: req.workspaceId });
  if (!job) throw ApiError.notFound('Import job not found');
  return sendSuccess(res, { deleted: true });
}));
router.get('/history', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.kind) filter.kind = req.query.kind;
  const [items, total] = await Promise.all([
    ImportJob.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ImportJob.countDocuments(filter),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
router.post('/:id/reprocess', requireRole('owner', 'admin', 'member'), asyncHandler(async (req, res) => {
  // Re-run normalization/dedupe from the stored RawRecords — no re-upload.
  const result = await reprocessImport(req.params.id, req.workspaceId);
  await logAudit({ workspaceId: req.workspaceId, userId: req.user.id, action: 'import.reprocess', entity: 'ImportJob', entityId: String(req.params.id), details: { reportType: result.reportType, inserted: result.insertedCount, skipped: result.skippedCount } });
  return sendSuccess(res, result);
}));
router.get('/:id', asyncHandler(async (req, res) => {
  const job = await ImportJob.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean();
  if (!job) throw ApiError.notFound('Import job not found');
  return sendSuccess(res, job);
}));
export default router;
