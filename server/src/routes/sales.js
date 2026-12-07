import express from 'express';
import { requireAuth, workspaceScope } from '../middleware/auth.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/errors.js';
import * as salesService from '../services/salesService.js';
const router = express.Router();
router.use(requireAuth, workspaceScope);
router.get('/', asyncHandler(async (req, res) => {
  const { items, meta } = await salesService.listSales(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
router.get('/summary', asyncHandler(async (req, res) => sendSuccess(res, await salesService.salesSummary(req.workspaceId, req.query))));
router.get('/by-book', asyncHandler(async (req, res) => sendSuccess(res, await salesService.salesByBook(req.workspaceId, req.query))));
router.get('/export', asyncHandler(async (req, res) => {
  const format = (req.query.format || 'csv').toString().toLowerCase();
  const { items } = await salesService.listSales(req.workspaceId, { ...req.query, limit: 5000, page: 1 });
  const rows = items.map((r) => ({ date: r.date ? new Date(r.date).toISOString().slice(0, 10) : '', asin: r.asin || '', marketplace: r.marketplace || '', format: r.format || '', type: r.type || '', units: r.units ?? 0, grossRevenue: r.grossRevenue ? Number(r.grossRevenue.toString()) : '', currency: r.currency || '' }));
  if (format === 'xlsx') {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sales');
    ws.columns = Object.keys(rows[0] || { date: '', asin: '' }).map((k) => ({ header: k, key: k }));
    ws.addRows(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="kdp-sales.xlsx"');
    await wb.xlsx.write(res);
    return res.end();
  }
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = Object.keys(rows[0] || { date: '', asin: '', marketplace: '', format: '', type: '', units: '', grossRevenue: '', currency: '' });
  const csv = [header.join(','), ...rows.map((r) => header.map((k) => esc(r[k])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="kdp-sales.csv"');
  return res.send(csv);
}));
router.get('/royalties', asyncHandler(async (req, res) => {
  const { items, meta, totalRoyalty } = await salesService.listRoyalties(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, { ...meta, totalRoyalty });
}));
router.get('/kenp', asyncHandler(async (req, res) => {
  const { items, meta } = await salesService.listKenp(req.workspaceId, req.query);
  return sendSuccess(res, items, 200, meta);
}));
export default router;
