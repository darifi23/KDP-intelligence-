// Notifications — the bell in the top bar.
//
// Pre-audit the top bar showed a hardcoded "No new notifications" message
// and never fetched anything, even though the Notification model and the
// daily-digest job already create real notifications. These endpoints are
// the read side: list the workspace's notifications (newest first),
// unread count, and mark-as-read. All scoped to the request workspace.
import express from 'express';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler, ApiError } from '../utils/errors.js';
import Notification from '../models/Notification.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';

const router = express.Router();
router.use(requireAuth, workspaceScope);

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  if (req.query.unread === 'true') filter.read = false;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ workspaceId: req.workspaceId, read: false }),
  ]);
  return sendSuccess(res, items, 200, { ...buildMeta({ page, limit, total }), unread });
}));

router.post('/:id/read', asyncHandler(async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: req.params.id, workspaceId: req.workspaceId },
    { $set: { read: true } },
    { new: true },
  ).lean();
  if (!n) throw ApiError.notFound('Notification not found');
  return sendSuccess(res, n);
}));

router.post('/read-all', asyncHandler(async (req, res) => {
  const result = await Notification.updateMany(
    { workspaceId: req.workspaceId, read: false },
    { $set: { read: true } },
  );
  return sendSuccess(res, { updated: result.modifiedCount ?? 0 });
}));

export default router;
