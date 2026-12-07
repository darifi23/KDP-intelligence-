import Expense from '../models/Expense.js';
import RoyaltyRecord from '../models/RoyaltyRecord.js';
import AdDailyMetric from '../models/AdDailyMetric.js';
import { parsePagination, buildMeta, parseDateRange } from '../utils/pagination.js';
import { fromDecimal128, round2, toDecimal128 } from '../utils/money.js';
import { netProfit, profitMargin } from '../utils/analytics.js';
import { ApiError } from '../utils/errors.js';

export async function financeOverview(workspaceId, query = {}) {
  const dr = parseDateRange(query);
  const dateFilter = dr ? { date: dr } : {};
  const marketplace = query.marketplace;
  const [royalties, ads, expenses] = await Promise.all([
    RoyaltyRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    AdDailyMetric.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    Expense.find({ workspaceId, ...dateFilter }).lean(),
  ]);
  const finalizedRoyalties = round2(royalties.filter((r) => r.status === 'finalized').reduce((a, r) => a + (fromDecimal128(r.royalty) ?? 0), 0)) ?? 0;
  // Sales-report royalties count toward total royalties, never toward finalized
  // (only a monthly royalty report can confirm finalization).
  const salesRoyalties = await (async () => {
    const { default: SalesRecord } = await import('../models/SalesRecord.js');
    const rows = await SalesRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean();
    return round2(rows.reduce((a, r) => a + (fromDecimal128(r.royalty) ?? 0), 0)) ?? 0;
  })();
  const totalRoyalties = round2((royalties.reduce((a, r) => a + (fromDecimal128(r.royalty) ?? 0), 0)) + salesRoyalties) ?? 0;
  const adSpend = round2(ads.reduce((a, r) => a + (fromDecimal128(r.spend) ?? 0), 0)) ?? 0;
  const otherExpenses = round2(expenses.reduce((a, r) => a + (fromDecimal128(r.amount) ?? 0), 0)) ?? 0;
  const profit = netProfit({ finalizedRoyalties, adExpenses: adSpend, otherExpenses });
  const byCategory = {};
  for (const e of expenses) {
    byCategory[e.category] = round2((byCategory[e.category] ?? 0) + (fromDecimal128(e.amount) ?? 0));
  }
  return { finalizedRoyalties, totalRoyalties, adSpend, otherExpenses, totalExpenses: round2(adSpend + otherExpenses), netProfit: profit, profitMargin: profitMargin(profit, finalizedRoyalties), byCategory, payouts: { count: 0, total: 0, note: 'KDP payouts are not tracked from royalty reports yet.' }, hasData: royalties.length + ads.length + expenses.length > 0 };
}
export async function listExpenses(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };
  if (query.category) filter.category = query.category;
  if (query.bookId) filter.bookId = query.bookId;
  const dr = parseDateRange(query);
  if (dr) filter.date = dr;
  const [items, total] = await Promise.all([
    Expense.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    Expense.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function createExpense(workspaceId, data) {
  const payload = { ...data, workspaceId, amount: toDecimal128(data.amount) };
  if (payload.originalAmount !== undefined) payload.originalAmount = toDecimal128(payload.originalAmount);
  return Expense.create(payload);
}
export async function deleteExpense(workspaceId, id) {
  const e = await Expense.findOneAndDelete({ _id: id, workspaceId });
  if (!e) throw ApiError.notFound('Expense not found');
  return e;
}
export async function monthlyPnl(workspaceId, query = {}) {
  const dr = parseDateRange(query);
  const dateFilter = dr ? { date: dr } : {};
  const marketplace = query.marketplace;
  const [royalties, ads, expenses] = await Promise.all([
    RoyaltyRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    AdDailyMetric.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    Expense.find({ workspaceId, ...dateFilter }).lean(),
  ]);
  const byMonth = {};
  const row = (d) => {
    const m = new Date(d).toISOString().slice(0, 7);
    byMonth[m] = byMonth[m] || { month: m, royalties: 0, adSpend: 0, otherExpenses: 0, netProfit: 0 };
    return byMonth[m];
  };
  for (const r of royalties) row(r.date).royalties = round2((row(r.date).royalties ?? 0) + (fromDecimal128(r.royalty) ?? 0));
  for (const r of ads) row(r.date).adSpend = round2((row(r.date).adSpend ?? 0) + (fromDecimal128(r.spend) ?? 0));
  for (const r of expenses) row(r.date).otherExpenses = round2((row(r.date).otherExpenses ?? 0) + (fromDecimal128(r.amount) ?? 0));
  return Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({ ...m, netProfit: round2(m.royalties - m.adSpend - m.otherExpenses) ?? 0 }));
}
export default { financeOverview, listExpenses, createExpense, deleteExpense, monthlyPnl };
