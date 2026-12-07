import express from 'express';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as adService from '../services/advertisingService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
router.get('/campaigns', asyncHandler(async (req, res) => {
  const { items, meta } = await adService.listCampaigns(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.get('/metrics', asyncHandler(async (req, res) => sendSuccess(res, await adService.adMetrics(req.workspaceId, req.query))));
router.get('/summary', asyncHandler(async (req, res) => sendSuccess(res, await adService.adMetrics(req.workspaceId, req.query))));
router.get('/performance', asyncHandler(async (req, res) => sendSuccess(res, await adService.adMetrics(req.workspaceId, req.query))));
router.get('/keywords', asyncHandler(async (req, res) => {
  const { items, meta } = await adService.listKeywords(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.get('/search-terms', asyncHandler(async (req, res) => {
  const { items, meta } = await adService.listSearchTerms(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
export default router;
