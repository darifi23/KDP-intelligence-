import SalesRecord from '../models/SalesRecord.js';
import RoyaltyRecord from '../models/RoyaltyRecord.js';
import KenpRecord from '../models/KenpRecord.js';
import AdDailyMetric from '../models/AdDailyMetric.js';
import Expense from '../models/Expense.js';
import Book from '../models/Book.js';
import { parseDateRange } from '../utils/pagination.js';
import { fromDecimal128, round2 } from '../utils/money.js';
import { aggregateAdMetrics, netProfit, profitMargin } from '../utils/analytics.js';
import { computeRoyaltyTotals, buildRoyaltyCoverage, royaltyCoverageKey } from '../utils/royaltyTotals.js';

function rangeFilter(workspaceId, query = {}) {
  const f = { workspaceId };
  if (query.marketplace) f.marketplace = query.marketplace;
  const dr = parseDateRange(query);
  if (dr) f.date = dr;
  return f;
}
export async function overview(workspaceId, query = {}) {
  const filter = rangeFilter(workspaceId, query);
  const [sales, royalties, kenp, ads, expenses, bookCount] = await Promise.all([
    SalesRecord.find(filter).lean(),
    RoyaltyRecord.find(filter).lean(),
    KenpRecord.find(filter).lean(),
    AdDailyMetric.find(filter).lean(),
    Expense.find({ workspaceId, ...(filter.date ? { date: filter.date } : {}), ...(query.marketplace ? {} : {}) }).lean(),
    Book.countDocuments({ workspaceId }),
  ]);
  const units = sales.reduce((a, r) => a + (r.units ?? 0), 0);
  const revenue = round2(sales.reduce((a, r) => a + (fromDecimal128(r.grossRevenue) ?? 0), 0)) ?? 0;
  // Royalty double-counting rule (see utils/royaltyTotals.js): a
  // RoyaltyRecord for a (book, marketplace, month) supersedes the
  // SalesRecord.royalty for that book/marketplace/month — the same money
  // must never be added twice.
  const royaltyTotals = computeRoyaltyTotals(
    sales.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0 })),
    royalties.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0, status: r.status })),
  );
  const finalizedRoyalties = royaltyTotals.finalizedTotal;
  const totalRoyalties = royaltyTotals.total;
  const kenpPages = kenp.reduce((a, r) => a + (r.kenpPages ?? 0), 0);
  const adTotals = aggregateAdMetrics(ads.map((r) => ({
    impressions: r.impressions ?? 0, clicks: r.clicks ?? 0,
    spend: fromDecimal128(r.spend) ?? 0, sales: fromDecimal128(r.sales) ?? 0, orders: r.orders ?? 0,
  })));
  const otherExpenses = round2(expenses.reduce((a, r) => a + (fromDecimal128(r.amount) ?? 0), 0)) ?? 0;
  const profit = netProfit({ finalizedRoyalties, adExpenses: adTotals.spend, otherExpenses });
  return {
    units, revenue, totalRoyalties, finalizedRoyalties, kenpPages, bookCount,
    advertising: adTotals,
    expenses: { otherExpenses, adSpend: adTotals.spend, total: round2(adTotals.spend + otherExpenses) ?? 0 },
    netProfit: profit,
    profitMargin: profitMargin(profit, revenue),
    hasData: sales.length + royalties.length + ads.length > 0,
  };
}
export async function performance(workspaceId, query = {}) {
  const filter = rangeFilter(workspaceId, query);
  const [sales, royalties, ads] = await Promise.all([
    SalesRecord.find(filter).sort({ date: 1 }).lean(),
    RoyaltyRecord.find(filter).sort({ date: 1 }).lean(),
    AdDailyMetric.find(filter).sort({ date: 1 }).lean(),
  ]);
  // Coverage set for the royalty rule: (book, marketplace, month) keys
  // that have an authoritative RoyaltyRecord.
  const covered = buildRoyaltyCoverage(royalties);
  const byDate = {};
  const row = (d) => {
    byDate[d] = byDate[d] || { date: d, units: 0, revenue: 0, adSpend: 0, royalty: 0, estimated: 0, finalized: 0 };
    return byDate[d];
  };
  for (const r of sales) {
    const d = new Date(r.date).toISOString().slice(0, 10);
    const x = row(d);
    x.units += r.units ?? 0;
    x.revenue = round2((x.revenue ?? 0) + (fromDecimal128(r.grossRevenue) ?? 0));
    // Royalty double-counting rule (see utils/royaltyTotals.js): a sales
    // row's royalty counts here only as an estimate, and only when no
    // RoyaltyRecord covers the same (book, marketplace, month).
    if (!covered.has(royaltyCoverageKey(r))) {
      const v = fromDecimal128(r.royalty) ?? 0;
      x.royalty = round2((x.royalty ?? 0) + v);
      x.estimated = round2((x.estimated ?? 0) + v);
    }
  }
  for (const r of royalties) {
    const d = new Date(r.date).toISOString().slice(0, 10);
    const x = row(d);
    const v = fromDecimal128(r.royalty) ?? 0;
    x.royalty = round2((x.royalty ?? 0) + v);
    if (r.status === 'finalized') x.finalized = round2((x.finalized ?? 0) + v);
    else x.estimated = round2((x.estimated ?? 0) + v);
  }
  for (const r of ads) {
    const d = new Date(r.date).toISOString().slice(0, 10);
    const x = row(d);
    x.adSpend = round2((x.adSpend ?? 0) + (fromDecimal128(r.spend) ?? 0));
  }
  const series = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => ({ ...x, netProfit: round2((x.royalty ?? 0) - (x.adSpend ?? 0)) ?? 0 }));
  return { series };
}
export async function topBooks(workspaceId, query = {}) {
  const filter = rangeFilter(workspaceId, query);
  const limit = Math.min(20, Math.max(1, parseInt(query.limit, 10) || 10));
  const sales = await SalesRecord.find(filter).lean();
  const byBook = {};
  for (const r of sales) {
    const k = String(r.bookId || r.asin || 'unknown');
    byBook[k] = byBook[k] || { bookId: r.bookId ? String(r.bookId) : null, asin: r.asin, units: 0, revenue: 0 };
    byBook[k].units += r.units ?? 0;
    byBook[k].revenue = round2((byBook[k].revenue ?? 0) + (fromDecimal128(r.grossRevenue) ?? 0));
  }
  const ranked = Object.values(byBook).sort((a, b) => b.revenue - a.revenue).slice(0, limit);
  const ids = ranked.map((r) => r.bookId).filter(Boolean);
  const books = await Book.find({ _id: { $in: ids }, workspaceId }).select('title author asin').lean();
  const byId = Object.fromEntries(books.map((b) => [String(b._id), b]));
  return ranked.map((r) => ({ ...r, title: byId[r.bookId]?.title || r.asin || 'Unknown', author: byId[r.bookId]?.author || null }));
}
export default { overview, performance, topBooks };
