import express from 'express';
import { z } from 'zod';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as keywordsService from '../services/keywordsService.js';
import * as competitorsService from '../services/competitorsService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
router.get('/keywords', asyncHandler(async (req, res) => {
  const { items, meta } = await keywordsService.listKeywords(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.post('/analyze', validate(z.object({ keyword: z.string().min(1), marketplace: z.string().optional() })), asyncHandler(async (req, res) => sendSuccess(res, await keywordsService.analyzeResearch(req.workspaceId, req.body))));
router.get('/niches', asyncHandler(async (req, res) => {
  const { items, meta } = await keywordsService.listNiches(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.get('/competitors', asyncHandler(async (req, res) => {
  const { items, meta } = await competitorsService.listCompetitors(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.post('/competitors', validate(z.object({ asin: z.string().min(1).max(20), title: z.string().optional(), author: z.string().optional(), marketplace: z.string().optional(), nicheId: z.string().optional(), bookId: z.string().optional(), notes: z.string().optional() })), asyncHandler(async (req, res) => sendSuccess(res, await competitorsService.createCompetitor(req.workspaceId, req.body), 201)));
router.get('/competitors/compare', asyncHandler(async (req, res) => sendSuccess(res, await competitorsService.compareCompetitors(req.workspaceId, req.query))));
router.get('/competitors/:id', asyncHandler(async (req, res) => sendSuccess(res, await competitorsService.getCompetitor(req.workspaceId, req.params.id))));
router.put('/competitors/:id', asyncHandler(async (req, res) => sendSuccess(res, await competitorsService.updateCompetitor(req.workspaceId, req.params.id, req.body))));
router.delete('/competitors/:id', asyncHandler(async (req, res) => { await competitorsService.deleteCompetitor(req.workspaceId, req.params.id); return sendSuccess(res, { deleted: true }); }));
router.post('/keywords', validate(z.object({ keyword: z.string().optional(), text: z.string().optional(), searchVolume: z.number().optional(), competition: z.string().optional(), marketplace: z.string().optional() })), asyncHandler(async (req, res) => sendSuccess(res, await keywordsService.createKeyword(req.workspaceId, req.body), 201)));
router.get('/keywords/:id', asyncHandler(async (req, res) => sendSuccess(res, await keywordsService.getKeyword(req.workspaceId, req.params.id))));
router.get('/keywords/:id/history', asyncHandler(async (req, res) => sendSuccess(res, await keywordsService.getKeywordHistory(req.workspaceId, { keywordId: req.params.id, marketplace: req.query.marketplace, from: req.query.from || req.query.startDate, to: req.query.to || req.query.endDate }))));
// Record (upsert) one day of metrics for a keyword: same keyword +
// marketplace + calendar day updates the existing row, never duplicates.
router.post('/keywords/:id/daily-metrics', validate(z.object({ date: z.string().optional(), demandEstimate: z.number().min(0).optional(), competition: z.enum(['low', 'medium', 'high', 'unknown']).optional(), trendDirection: z.enum(['rising', 'declining', 'stable']).optional(), source: z.enum(['amazon', 'google-trends', 'reddit', 'manual', 'ai', 'import']).optional(), confidence: z.enum(['high', 'medium', 'low']).optional() })), asyncHandler(async (req, res) => {
  const keyword = await keywordsService.getKeyword(req.workspaceId, req.params.id);
  return sendSuccess(res, await keywordsService.recordKeywordDailyMetric(req.workspaceId, { keyword: keyword.text, marketplace: keyword.marketplace, ...req.body }), 201);
}));
router.delete('/keywords/:id', asyncHandler(async (req, res) => { await keywordsService.deleteKeyword(req.workspaceId, req.params.id); return sendSuccess(res, { deleted: true }); }));
export default router;
