import express from 'express';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as trendsService from '../services/trendsService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
router.get('/opportunities', asyncHandler(async (req, res) => sendSuccess(res, await trendsService.opportunities(req.workspaceId, req.query))));
router.get('/categories', asyncHandler(async (req, res) => {
  const Trend = (await import('../models/Trend.js')).default;
  const categories = await Trend.distinct('category', { workspaceId: req.workspaceId });
  return sendSuccess(res, categories.filter(Boolean));
}));
router.get('/', asyncHandler(async (req, res) => {
  const { items, meta } = await trendsService.listTrends(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.get('/:id', asyncHandler(async (req, res) => sendSuccess(res, await trendsService.getTrend(req.workspaceId, req.params.id))));
export default router;
