import express from 'express';
import { z } from 'zod';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as booksService from '../services/booksService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
const bookSchema = z.object({
  title: z.string().min(1).max(500), subtitle: z.string().optional(), author: z.string().optional(),
  asin: z.string().max(20).optional(), format: z.enum(['ebook','paperback','hardcover','audiobook','other']).optional(),
  language: z.string().optional(), marketplace: z.string().optional(),
  status: z.enum(['Research','Idea','Planning','Writing','Editing','Design','Ready','Published','Advertising','Scaling','Archived']).optional(),
  publishedAt: z.string().optional(), price: z.number().nonnegative().optional(),
  currency: z.string().optional(), royaltyRate: z.number().min(0).max(1).optional(),
  categories: z.array(z.string()).optional(), keywords: z.array(z.string()).optional(),
  nicheId: z.string().optional(), description: z.string().optional(), coverUrl: z.string().optional(),
  pageCount: z.number().int().nonnegative().optional(),
});
router.get('/', asyncHandler(async (req, res) => {
  const { items, meta } = await booksService.listBooks(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.get('/:id', asyncHandler(async (req, res) => sendSuccess(res, await booksService.getBook(req.workspaceId, req.params.id))));
router.post('/', validate(bookSchema), asyncHandler(async (req, res) => sendSuccess(res, await booksService.createBook(req.workspaceId, req.body), 201)));
router.patch('/:id', validate(bookSchema.partial()), asyncHandler(async (req, res) => sendSuccess(res, await booksService.updateBook(req.workspaceId, req.params.id, req.body))));
router.patch('/:id/status', validate(z.object({ status: z.enum(['Research','Idea','Planning','Writing','Editing','Design','Ready','Published','Advertising','Scaling','Archived']) })), asyncHandler(async (req, res) => sendSuccess(res, await booksService.updateBook(req.workspaceId, req.params.id, { status: req.body.status }))));
router.get('/:id/performance', asyncHandler(async (req, res) => {
  const { series, summary } = await booksService.getBookPerformance(req.workspaceId, req.params.id, req.query);
  return sendSuccess(res, series, 200, { summary });
}));
router.put('/:id', validate(bookSchema.partial()), asyncHandler(async (req, res) => sendSuccess(res, await booksService.updateBook(req.workspaceId, req.params.id, req.body))));
router.delete('/:id', asyncHandler(async (req, res) => { await booksService.deleteBook(req.workspaceId, req.params.id); return sendSuccess(res, { deleted: true }); }));
export default router;
