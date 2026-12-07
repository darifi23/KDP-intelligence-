// PURE analytics functions — no DB, no side effects. All ratios return null
// when the denominator is zero / missing (undefined), never Infinity/NaN.
// Money inputs are plain numbers here; Decimal128 conversion lives in money.js.
import { safeDiv, round2 } from './money.js';

export function ctr(clicks, impressions) {
  const r = safeDiv(clicks, impressions);
  return r === null ? null : round2(r * 100);
}
export function cpc(spend, clicks) {
  const r = safeDiv(spend, clicks);
  return r === null ? null : round2(r);
}
export function acos(spend, sales) {
  const r = safeDiv(spend, sales);
  return r === null ? null : round2(r * 100);
}
export function roas(sales, spend) {
  const r = safeDiv(sales, spend);
  return r === null ? null : round2(r);
}
export function conversionRate(orders, clicks) {
  const r = safeDiv(orders, clicks);
  return r === null ? null : round2(r * 100);
}
export function breakEvenAcos(royaltyPerSale, price) {
  // Break-even ACOS = royalty per sale / price. If royalty is unknown, null.
  if (royaltyPerSale === null || royaltyPerSale === undefined || price === null || price === undefined) return null;
  const r = safeDiv(royaltyPerSale, price);
  return r === null ? null : round2(r * 100);
}
export function netProfit({ finalizedRoyalties = 0, adExpenses = 0, otherExpenses = 0 } = {}) {
  const r = (finalizedRoyalties ?? 0) - (adExpenses ?? 0) - (otherExpenses ?? 0);
  return round2(r);
}
export function profitMargin(netProfitValue, revenue) {
  const r = safeDiv(netProfitValue, revenue);
  return r === null ? null : round2(r * 100);
}
export function roi(netProfitValue, totalCost) {
  const r = safeDiv(netProfitValue, totalCost);
  return r === null ? null : round2(r * 100);
}
// Aggregate a list of daily ad metrics into totals + derived ratios.
export function aggregateAdMetrics(rows = []) {
  const totals = rows.reduce((acc, r) => ({
    impressions: acc.impressions + (r.impressions ?? 0),
    clicks: acc.clicks + (r.clicks ?? 0),
    spend: acc.spend + (r.spend ?? 0),
    sales: acc.sales + (r.sales ?? 0),
    orders: acc.orders + (r.orders ?? 0),
  }), { impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0 });
  return {
    ...totals,
    spend: round2(totals.spend),
    sales: round2(totals.sales),
    ctr: ctr(totals.clicks, totals.impressions),
    cpc: cpc(totals.spend, totals.clicks),
    acos: acos(totals.spend, totals.sales),
    roas: roas(totals.sales, totals.spend),
    conversionRate: conversionRate(totals.orders, totals.clicks),
  };
}
export default { ctr, cpc, acos, roas, conversionRate, breakEvenAcos, netProfit, profitMargin, roi, aggregateAdMetrics };
