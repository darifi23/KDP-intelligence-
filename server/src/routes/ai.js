import express from 'express';
import { z } from 'zod';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import AiInsight from '../models/AiInsight.js';
import SalesRecord from '../models/SalesRecord.js';
import AdDailyMetric from '../models/AdDailyMetric.js';
import * as ai from '../ai/index.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';

const router = express.Router();
router.use(requireAuth, workspaceScope);

// GET /ai/insights and /ai/recommendations return stored AiInsight
// documents, each carrying `mode` ('llm' | 'deterministic') and `provider`
// so the UI can show honestly whether an LLM wrote the prose.
// POST /ai/analyze runs the deterministic analyst over real workspace data
// and, when an LLM provider is configured, adds LLM prose on top;
// without a configured provider it falls back to deterministic analysis.
router.get('/recommendations', asyncHandler(async (req, res) => {
  const [salesCount, adCount] = await Promise.all([
    SalesRecord.countDocuments({ workspaceId: req.workspaceId }),
    AdDailyMetric.countDocuments({ workspaceId: req.workspaceId }),
  ]);
  const hasData = salesCount + adCount > 0;
  const { page, limit, skip } = parsePagination(req.query);
  const [items, total] = await Promise.all([
    AiInsight.find({ workspaceId: req.workspaceId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AiInsight.countDocuments({ workspaceId: req.workspaceId }),
  ]);
  const recommendations = items.map((i) => ({
    id: String(i._id), title: i.title, recommendation: i.body, summary: i.body,
    reasoning: i.body, confidence: i.data?.confidence || 'medium',
    impact: i.data?.expectedImpact || null, expectedImpact: i.data?.expectedImpact || null,
    timePeriod: i.data?.timePeriod || null, sources: i.data?.sources || [],
    supportingData: i.data?.supportingData || null, createdAt: i.createdAt,
    // Which mode produced this insight: 'llm' (configured LLM wrote the
    // prose over the deterministic analysis) or 'deterministic' (rule-based
    // only — no LLM configured or the LLM call failed). `provider` is the
    // LLM provider label when mode is 'llm', otherwise null.
    mode: i.mode || 'deterministic', provider: i.provider || null, model: i.model || null,
  }));
  return sendSuccess(res, { recommendations, hasData, insufficientData: !hasData && recommendations.length === 0, count: total }, 200, buildMeta({ page, limit, total }));
}));
router.post('/ask', validate(z.object({ question: z.string().min(1), scope: z.string().optional(), bookId: z.string().optional(), startDate: z.string().optional(), endDate: z.string().optional() })), asyncHandler(async (req, res) => {
  const result = await ai.analyzeWorkspace(req.workspaceId, { ...req.body, start: req.body.startDate, end: req.body.endDate });
  if (!result.available) return sendSuccess(res, { answer: { text: result.reason, insufficientData: true }, available: false });
  const top = result.analysis?.recommendations?.[0];
  return sendSuccess(res, { answer: { text: top ? `${top.recommendation} — ${top.reasoning}` : 'Analysis complete; see recommendations.', question: req.body.question, recommendations: result.analysis?.recommendations || [] }, available: true, analysis: result.analysis });
}));
router.post('/analyze', validate(z.object({ scope: z.string().optional(), bookId: z.string().optional(), question: z.string().optional(), startDate: z.string().optional(), endDate: z.string().optional() })), asyncHandler(async (req, res) => {
  const [salesCount, adCount] = await Promise.all([
    SalesRecord.countDocuments({ workspaceId: req.workspaceId }),
    AdDailyMetric.countDocuments({ workspaceId: req.workspaceId }),
  ]);
  const hasData = salesCount + adCount > 0;
  if (!hasData) {
    return sendSuccess(res, { hasData: false, available: false, message: 'Insufficient data for AI analysis. Import sales or advertising data first, then run analysis again.', salesCount, adCount });
  }
  const result = await ai.analyzeWorkspace(req.workspaceId, req.body);
  return sendSuccess(res, { hasData: true, ...result });
}));
router.get('/insights', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId };
  if (req.query.type) filter.type = req.query.type;
  if (req.query.status) filter.status = req.query.status;
  const [items, total] = await Promise.all([
    AiInsight.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AiInsight.countDocuments(filter),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
router.get('/reports', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { workspaceId: req.workspaceId, type: 'report' };
  const [items, total] = await Promise.all([
    AiInsight.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AiInsight.countDocuments(filter),
  ]);
  return sendSuccess(res, items, 200, buildMeta({ page, limit, total }));
}));
export default router;
