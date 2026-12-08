import Expense from '../models/Expense.js';
import RoyaltyRecord from '../models/RoyaltyRecord.js';
import AdDailyMetric from '../models/AdDailyMetric.js';
import { parsePagination, buildMeta, parseDateRange } from '../utils/pagination.js';
import { fromDecimal128, round2, toDecimal128 } from '../utils/money.js';
import { netProfit, profitMargin } from '../utils/analytics.js';
import { computeRoyaltyTotals, buildRoyaltyCoverage, royaltyCoverageKey } from '../utils/royaltyTotals.js';
import { ApiError } from '../utils/errors.js';

import { loadRateMap, sumConverted, currencyMeta } from '../utils/currency.js';

// Convert a set of { amount, currency, date } rows to the requested
// currency using STORED exchange rates only (see utils/currency.js).
async function convertRows(rows, to) {
  if (!to) return { rows, conversion: null };
  const rateMap = await loadRateMap({
    fromCurrencies: [...new Set(rows.map((r) => r.currency))],
    to,
    dates: rows.map((r) => r.date).filter(Boolean),
  });
  const converted = [];
  const unconverted = {};
  let applied = true;
  for (const row of rows) {
    const { total, converted: ok, unconverted: unc } = sumConverted(
      [{ amount: row.amount, currency: row.currency, date: row.date }], to, rateMap);
    converted.push({ ...row, amount: total });
    if (!ok) {
      applied = false;
      for (const [code, amt] of Object.entries(unc)) unconverted[code] = round2((unconverted[code] ?? 0) + amt) ?? 0;
    }
  }
  return { rows: converted, conversion: { applied, unconverted } };
}

export async function financeOverview(workspaceId, query = {}) {
  const dr = parseDateRange(query);
  const dateFilter = dr ? { date: dr } : {};
  const marketplace = query.marketplace;
  const targetCurrency = query.currency ? String(query.currency).toUpperCase() : null;
  const [royalties, ads, expenses] = await Promise.all([
    RoyaltyRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    AdDailyMetric.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    Expense.find({ workspaceId, ...dateFilter }).lean(),
  ]);
  // Royalty double-counting rule (see utils/royaltyTotals.js): when a
  // RoyaltyRecord exists for a (book, marketplace, month), it wins and the
  // SalesRecord.royalty for that book/marketplace/month is NOT also added.
  // Sales-report royalties count toward total royalties only as estimates
  // for months with no royalty report, never toward finalized.
  const salesRows = await (async () => {
    const { default: SalesRecord } = await import('../models/SalesRecord.js');
    return SalesRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean();
  })();
  const royaltyTotals = computeRoyaltyTotals(
    salesRows.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0, currency: r.currency })),
    royalties.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0, status: r.status, currency: r.currency })),
  );
  const totalRoyalties = royaltyTotals.total;
  // Finalized = status 'finalized' OR 'paid' (computeRoyaltyTotals counts
  // both). Pre-audit this filtered on 'finalized' only, so paid royalties
  // were silently excluded from Net Profit.
  let finalizedRoyalties = royaltyTotals.finalizedTotal;
  let adSpend = round2(ads.reduce((a, r) => a + (fromDecimal128(r.spend) ?? 0), 0)) ?? 0;
  let otherExpenses = round2(expenses.reduce((a, r) => a + (fromDecimal128(r.amount) ?? 0), 0)) ?? 0;
  let conversion = null;
  if (targetCurrency) {
    const royaltyConv = await convertRows(
      royalties.map((r) => ({ amount: fromDecimal128(r.royalty) ?? 0, currency: r.currency, date: r.date, status: r.status })),
      targetCurrency);
    const salesConv = await convertRows(
      salesRows.map((r) => ({ amount: fromDecimal128(r.royalty) ?? 0, currency: r.currency, date: r.date })),
      targetCurrency);
    const convertedTotals = computeRoyaltyTotals(
      salesRows.map((r, i) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: salesConv.rows[i]?.amount ?? 0 })),
      royalties.map((r, i) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: royaltyConv.rows[i]?.amount ?? 0, status: r.status })),
    );
    finalizedRoyalties = convertedTotals.finalizedTotal;
    const adConv = await convertRows(ads.map((r) => ({ amount: fromDecimal128(r.spend) ?? 0, currency: r.currency, date: r.date })), targetCurrency);
    adSpend = adConv.rows.reduce((a, r) => a + (r.amount ?? 0), 0);
    const expConv = await convertRows(expenses.map((r) => ({ amount: fromDecimal128(r.amount) ?? 0, currency: r.currency, date: r.date })), targetCurrency);
    otherExpenses = expConv.rows.reduce((a, r) => a + (r.amount ?? 0), 0);
    const unconverted = { ...royaltyConv.conversion.unconverted, ...salesConv.conversion.unconverted, ...adConv.conversion.unconverted, ...expConv.conversion.unconverted };
    conversion = { to: targetCurrency, applied: [royaltyConv, salesConv, adConv, expConv].every((c) => c.conversion.applied), unconverted };
    // Recompute the total with converted values too.
    const totalConv = convertedTotals.total;
    const profit = netProfit({ finalizedRoyalties, adExpenses: adSpend, otherExpenses });
    const byCategory = {};
    for (const e of expenses) {
      byCategory[e.category] = round2((byCategory[e.category] ?? 0) + (fromDecimal128(e.amount) ?? 0));
    }
    const meta = currencyMeta([...royalties, ...ads, ...expenses], targetCurrency, conversion);
    return { finalizedRoyalties, totalRoyalties: totalConv, adSpend, otherExpenses, totalExpenses: round2(adSpend + otherExpenses), netProfit: profit, profitMargin: profitMargin(profit, finalizedRoyalties), byCategory, payouts: { count: 0, total: 0, note: 'KDP payouts are not tracked from royalty reports yet.' }, hasData: royalties.length + ads.length + expenses.length > 0, currencies: meta.currencies, mixedCurrency: meta.mixedCurrency, conversion };
  }
  const profit = netProfit({ finalizedRoyalties, adExpenses: adSpend, otherExpenses });
  const byCategory = {};
  for (const e of expenses) {
    byCategory[e.category] = round2((byCategory[e.category] ?? 0) + (fromDecimal128(e.amount) ?? 0));
  }
  const meta = currencyMeta([...royalties, ...ads, ...expenses], targetCurrency, conversion);
  return { finalizedRoyalties, totalRoyalties, adSpend, otherExpenses, totalExpenses: round2(adSpend + otherExpenses), netProfit: profit, profitMargin: profitMargin(profit, finalizedRoyalties), byCategory, payouts: { count: 0, total: 0, note: 'KDP payouts are not tracked from royalty reports yet.' }, hasData: royalties.length + ads.length + expenses.length > 0, currencies: meta.currencies, mixedCurrency: meta.mixedCurrency, conversion };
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
  const { default: SalesRecord } = await import('../models/SalesRecord.js');
  const [royalties, ads, expenses, salesRows] = await Promise.all([
    RoyaltyRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    AdDailyMetric.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
    Expense.find({ workspaceId, ...dateFilter }).lean(),
    SalesRecord.find({ workspaceId, ...dateFilter, ...(marketplace ? { marketplace } : {}) }).lean(),
  ]);
  const byMonth = {};
  const row = (d) => {
    const m = new Date(d).toISOString().slice(0, 7);
    byMonth[m] = byMonth[m] || { month: m, royalties: 0, finalizedRoyalties: 0, adSpend: 0, otherExpenses: 0, netProfit: 0 };
    return byMonth[m];
  };
  for (const r of royalties) {
    row(r.date).royalties = round2((row(r.date).royalties ?? 0) + (fromDecimal128(r.royalty) ?? 0));
    if (r.status === 'finalized' || r.status === 'paid') row(r.date).finalizedRoyalties = round2((row(r.date).finalizedRoyalties ?? 0) + (fromDecimal128(r.royalty) ?? 0));
  }
  // Royalty double-counting rule (see utils/royaltyTotals.js): sales-report
  // royalty counts for a month only when no RoyaltyRecord covers the same
  // (book, marketplace, month). Sales royalties are estimates — they add
  // to `royalties` (total) but never to `finalizedRoyalties` or net profit.
  const covered = buildRoyaltyCoverage(royalties);
  for (const r of salesRows) {
    if (covered.has(royaltyCoverageKey(r))) continue;
    row(r.date).royalties = round2((row(r.date).royalties ?? 0) + (fromDecimal128(r.royalty) ?? 0));
  }
  for (const r of ads) row(r.date).adSpend = round2((row(r.date).adSpend ?? 0) + (fromDecimal128(r.spend) ?? 0));
  for (const r of expenses) row(r.date).otherExpenses = round2((row(r.date).otherExpenses ?? 0) + (fromDecimal128(r.amount) ?? 0));
  // Net Profit = Finalized Royalties − Ad Spend − Other Expenses (same
  // definition as financeOverview). Pre-audit this used total royalties
  // (including estimates), so the chart disagreed with the KPI.
  return Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({ ...m, netProfit: round2(m.finalizedRoyalties - m.adSpend - m.otherExpenses) ?? 0 }));
}
export default { financeOverview, listExpenses, createExpense, deleteExpense, monthlyPnl };
