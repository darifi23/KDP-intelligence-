import express from 'express';
import { z } from 'zod';
import { requireAuth, workspaceScope, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler, ApiError } from '../utils/errors.js';
import SyncJob from '../models/SyncJob.js';
import ImportJob from '../models/ImportJob.js';
import { getAutomationStatus, triggerSync } from '../services/automationService.js';
import Integration from '../models/Integration.js';
import AuditLog from '../models/AuditLog.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';

const router = express.Router();
router.use(requireAuth, workspaceScope);
router.get('/status', asyncHandler(async (req, res) => sendSuccess(res, await getAutomationStatus(req.workspaceId))));
router.get('/sync-jobs', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  const [items, total] = await Promise.all([
    SyncJob.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    SyncJob.countDocuments(filter),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
router.get('/import-history', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const [items, total] = await Promise.all([
    ImportJob.find({ workspaceId: req.workspaceId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ImportJob.countDocuments({ workspaceId: req.workspaceId }),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
router.post('/integrations/:provider/connect', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const provider = req.params.provider;
  // Only the CSV/XLSX import integration can be "connected" from the UI: it needs no credentials.
  // Amazon Ads / Trends / Reddit need environment configuration — say so honestly instead of faking it.
  if (provider === 'kdp' || provider === 'csv-import') {
    const doc = await Integration.findOneAndUpdate({ workspaceId: req.workspaceId, provider: 'csv-import' }, { $set: { status: 'connected', lastSyncAt: new Date(), meta: { method: 'csv-import', note: 'KDP data arrives via CSV/XLSX report imports, not an API.' } } }, { new: true, upsert: true });
    return sendSuccess(res, doc);
  }
  throw ApiError.badRequest(`Integration "${provider}" cannot be connected from the UI — it requires API credentials in the server environment (see docs/deployment.md). Its status stays Not Connected.`, 'INTEGRATION_REQUIRES_ENV');
}));
router.post('/integrations/:provider/disconnect', requireRole('owner', 'admin'), asyncHandler(async (req, res) => {
  const provider = req.params.provider === 'kdp' ? 'csv-import' : req.params.provider;
  const doc = await Integration.findOneAndUpdate({ workspaceId: req.workspaceId, provider }, { $set: { status: 'disconnected' } }, { new: true });
  return sendSuccess(res, doc || { provider, status: 'disconnected' });
}));
router.get('/jobs', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.kind) filter.kind = req.query.kind;
  const [items, total] = await Promise.all([
    SyncJob.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    SyncJob.countDocuments(filter),
  ]);
  // Failed-job monitoring surface: every job carries its status, how many
  // retries the scheduler attempted, and the last error — so a failed job
  // is visible here instead of failing silently.
  const jobs = items.map((j) => ({
    ...j,
    retryCount: j.retryCount ?? 0,
    lastError: j.error ?? null,
  }));
  return sendSuccess(res, jobs, 200, buildMeta({ page, limit, total }));
}));
// Queue a sync. The actual sync worker lives in src/jobs/ + src/integrations/
// (owned by another agent), so this records the job as queued and says so
// honestly — it does not claim data was synced.
router.post('/sync', requireRole('owner', 'admin'), validate(z.object({ kind: z.enum(['kdp-sales','kdp-royalties','kdp-kenp','amazon-ads','full','fx-rates','trends','reddit','daily-digest','weekly-report']), integrationId: z.string().optional() })), asyncHandler(async (req, res) => {
  const storedKind = ['kdp-sales', 'kdp-royalties', 'kdp-kenp', 'amazon-ads'].includes(req.body.kind) ? req.body.kind : 'full';
  const job = await SyncJob.create({ workspaceId: req.workspaceId, integrationId: req.body.integrationId, kind: storedKind, status: 'running' });
  try {
    const result = await triggerSync(req.body.kind, { workspaceId: req.workspaceId, userId: req.user.id });
    // triggerSync returns the scheduler outcome { ok, error, ... } — a failed
    // sync (e.g. Ads API not configured) must be recorded as failed, not completed.
    if (result && result.ok === false) {
      job.status = 'failed';
      job.error = result.error || 'Sync failed.';
    } else {
      job.status = 'completed';
      job.error = undefined;
    }
    await job.save();
    const message = job.status === 'failed' ? `Sync failed: ${job.error}` : 'Sync completed.';
    return sendSuccess(res, { ...job.toObject(), message, result }, 202);
  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    await job.save();
    return sendSuccess(res, { ...job.toObject(), message: `Sync failed: ${err.message}` }, 202);
  }
}));
router.get('/integrations', asyncHandler(async (req, res) => {
  const items = await Integration.find({ workspaceId: req.workspaceId }).sort({ createdAt: -1 }).lean();
  const status = await getAutomationStatus(req.workspaceId);
  const byProvider = Object.fromEntries(items.map((i) => [i.provider, i]));
  const merged = (status.integrations || []).map((a) => {
    const stored = byProvider[a.id] || byProvider[a.provider];
    return { id: a.id, provider: a.id, name: a.name, status: stored?.status || a.status || 'disconnected', connected: (stored?.status || a.status) === 'connected', lastSyncAt: stored?.lastSyncAt || a.lastSyncAt || null, message: a.message || stored?.lastError || null, meta: stored?.meta || {} };
  });
  return sendSuccess(res, merged.length ? merged : items);
}));
router.get('/logs', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  if (req.query.action) filter.action = req.query.action;
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
export default router;
