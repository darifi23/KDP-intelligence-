import express from 'express';
import { z } from 'zod';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as financeService from '../services/financeService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
const expenseSchema = z.object({
  bookId: z.string().optional(), campaignId: z.string().optional(),
  date: z.string(), category: z.enum(['ads','cover','editing','formatting','tools','tax','other']),
  description: z.string().optional(), amount: z.number().positive(),
  currency: z.string().optional(), originalCurrency: z.string().optional(),
  originalAmount: z.number().positive().optional(), recurring: z.boolean().optional(),
});
router.get('/overview', asyncHandler(async (req, res) => sendSuccess(res, await financeService.financeOverview(req.workspaceId, req.query))));
router.get('/summary', asyncHandler(async (req, res) => sendSuccess(res, await financeService.financeOverview(req.workspaceId, req.query))));
router.get('/pnl', asyncHandler(async (req, res) => sendSuccess(res, await financeService.monthlyPnl(req.workspaceId, req.query))));
router.get('/expenses', asyncHandler(async (req, res) => {
  const { items, meta } = await financeService.listExpenses(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.post('/expenses', validate(expenseSchema), asyncHandler(async (req, res) => sendSuccess(res, await financeService.createExpense(req.workspaceId, req.body), 201)));
router.delete('/expenses/:id', asyncHandler(async (req, res) => { await financeService.deleteExpense(req.workspaceId, req.params.id); return sendSuccess(res, { deleted: true }); }));
export default router;
