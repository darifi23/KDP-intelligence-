import express from 'express';
import { z } from 'zod';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as trendsService from '../services/trendsService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
/**
 * POST /trends/sync — one live fetch from a public source, then store it
 * as a Trend + TrendSnapshots. `source` is 'google-trends' or 'reddit';
 * at most one fetch per source call (rate-limit respectful). Fails honestly
 * when the source is not configured or the fetch fails — never fabricates.
 */
router.post('/sync', validate(z.object({ source: z.enum(['google-trends', 'reddit']), term: z.string().min(1), geo: z.string().optional(), timeframe: z.string().optional(), subreddits: z.array(z.string()).optional() })), asyncHandler(async (req, res) => {
  const { source, term, geo, timeframe, subreddits } = req.body;
  const result = source === 'google-trends'
    ? await trendsService.syncGoogleTrend(req.workspaceId, { term, geo, timeframe })
    : await trendsService.syncRedditTrend(req.workspaceId, { term, subreddits });
  return sendSuccess(res, result);
}));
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
