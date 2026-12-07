import SalesRecord from '../models/SalesRecord.js';
import RoyaltyRecord from '../models/RoyaltyRecord.js';
import KenpRecord from '../models/KenpRecord.js';
import { parsePagination, buildMeta, parseDateRange } from '../utils/pagination.js';
import { fromDecimal128, round2 } from '../utils/money.js';
import { computeRoyaltyTotals } from '../utils/royaltyTotals.js';

function baseFilter(workspaceId, query = {}) {
  const f = { workspaceId };
  if (query.marketplace) f.marketplace = query.marketplace;
  if (query.asin) f.asin = query.asin.toUpperCase();
  if (query.bookId) f.bookId = query.bookId;
  const dr = parseDateRange(query);
  if (dr) f.date = dr;
  return f;
}
function sumField(rows, field) { return round2(rows.reduce((a, r) => a + (fromDecimal128(r[field]) ?? 0), 0)) ?? 0; }

export async function listSales(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = baseFilter(workspaceId, query);
  if (query.type) filter.type = query.type;
  const [items, total] = await Promise.all([
    SalesRecord.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    SalesRecord.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function salesSummary(workspaceId, query = {}) {
  const filter = baseFilter(workspaceId, query);
  const [sales, royalties, kenp] = await Promise.all([
    SalesRecord.find(filter).lean(), RoyaltyRecord.find(filter).lean(), KenpRecord.find(filter).lean(),
  ]);
  const units = sales.reduce((a, r) => a + (r.units ?? 0), 0);
  const revenue = sumField(sales, 'grossRevenue');
  // Royalty double-counting rule (see utils/royaltyTotals.js): when a
  // RoyaltyRecord exists for a (book, marketplace, month), it wins and the
  // SalesRecord.royalty for that book/marketplace/month is NOT also added.
  const royaltyTotals = computeRoyaltyTotals(
    sales.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0 })),
    royalties.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0, status: r.status })),
  );
  const royaltyTotal = royaltyTotals.total;
  const estimatedRoyalties = royaltyTotals.estimatedRoyaltyTotal;
  const finalizedRoyalties = royaltyTotals.finalizedTotal;
  const kenpPages = kenp.reduce((a, r) => a + (r.kenpPages ?? 0), 0);
  const byFormat = {};
  for (const r of sales) {
    const f = r.format || 'other';
    byFormat[f] = byFormat[f] || { format: f, units: 0, revenue: 0 };
    byFormat[f].units += r.units ?? 0;
    byFormat[f].revenue = round2((byFormat[f].revenue ?? 0) + (fromDecimal128(r.grossRevenue) ?? 0));
  }
  const byMarketplace = {};
  for (const r of sales) {
    const m = r.marketplace || 'unknown';
    byMarketplace[m] = byMarketplace[m] || { units: 0, revenue: 0 };
    byMarketplace[m].units += r.units ?? 0;
    byMarketplace[m].revenue = round2((byMarketplace[m].revenue ?? 0) + (fromDecimal128(r.grossRevenue) ?? 0));
  }
  return { units, revenue, royaltyTotal, estimatedRoyalties, finalizedRoyalties, salesEstimatedRoyalties: royaltyTotals.salesEstimatedTotal, salesSupersededRoyalties: royaltyTotals.salesSupersededTotal, kenpPages, byMarketplace, byFormat: Object.values(byFormat), recordCount: sales.length, orders: null };
}
export async function listRoyalties(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = baseFilter(workspaceId, query);
  if (query.status) filter.status = query.status;
  const [items, total] = await Promise.all([
    RoyaltyRecord.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    RoyaltyRecord.countDocuments(filter),
  ]);
  const totalRoyalty = sumField(await RoyaltyRecord.find(filter).lean(), 'royalty');
  return { items, meta: buildMeta({ page, limit, total }), totalRoyalty };
}
export async function listKenp(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = baseFilter(workspaceId, query);
  const [items, total] = await Promise.all([
    KenpRecord.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    KenpRecord.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function salesByBook(workspaceId, query = {}) {
  const filter = baseFilter(workspaceId, query);
  const sales = await SalesRecord.find(filter).lean();
  const byBook = {};
  for (const r of sales) {
    const k = String(r.bookId || r.asin || 'unknown');
    byBook[k] = byBook[k] || { bookId: r.bookId ? String(r.bookId) : null, asin: r.asin, units: 0, revenue: 0 };
    byBook[k].units += r.units ?? 0;
    byBook[k].revenue = round2((byBook[k].revenue ?? 0) + (fromDecimal128(r.grossRevenue) ?? 0));
  }
  return Object.values(byBook).sort((a, b) => b.revenue - a.revenue);
}
export default { listSales, salesSummary, listRoyalties, listKenp, salesByBook };
