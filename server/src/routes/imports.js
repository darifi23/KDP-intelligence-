import express from 'express';
import { requireAuth, workspaceScope, requireRole } from '../middleware/auth.js';
import { singleUpload } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimit.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler, ApiError } from '../utils/errors.js';
import ImportJob from '../models/ImportJob.js';
import { createImport } from '../services/importService.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';
import { logAudit } from '../services/auditService.js';

const router = express.Router();
router.use(requireAuth, workspaceScope);
// POST /imports/upload — accepts the file and records an ImportJob as queued.
// Actual CSV/XLSX parsing lives in src/parsers/ (owned by another agent).
// That agent has since landed ImportPipeline, but it needs a persistence
// `store` injected and is not yet wired to this endpoint — so this route
// does NOT invent parsed data: it stores the job honestly and returns 202.
const KIND_TO_REPORT_TYPE = { sales: 'kdp-sales', royalties: 'kdp-royalty', royalty: 'kdp-royalty', kenp: 'kdp-kenp', advertising: 'ads-campaign', ads: 'ads-campaign' };
async function handleUpload(req, res) {
  const kind = req.query.kind || req.body?.kind;
  if (!['sales', 'royalties', 'royalty', 'kenp', 'advertising', 'ads', 'expenses'].includes(kind)) {
    throw ApiError.badRequest('Query param "kind" must be one of: sales, royalties, kenp, advertising, expenses', 'INVALID_KIND');
  }
  if (!req.file) throw ApiError.badRequest('No file uploaded — send a CSV or Excel file as the "file" field', 'NO_FILE');
  // Expenses have no KDP/Ads report parser yet: record honestly as queued for manual entry via Finance.
  if (kind === 'expenses') {
    const job = await ImportJob.create({ workspaceId: req.workspaceId, userId: req.user.id, kind: 'expenses', marketplace: req.query.marketplace || 'amazon.com', fileName: req.file.originalname, fileSize: req.file.size, mimeType: req.file.mimetype, status: 'queued', message: 'Expense files have no report parser yet — log expenses manually in Finance. File was received but no rows were imported.' });
    return sendSuccess(res, { ...job.toObject(), message: job.message }, 202);
  }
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
router.get('/:id', asyncHandler(async (req, res) => {
  const job = await ImportJob.findOne({ _id: req.params.id, workspaceId: req.workspaceId }).lean();
  if (!job) throw ApiError.notFound('Import job not found');
  return sendSuccess(res, job);
}));
export default router;
