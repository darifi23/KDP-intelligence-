/**
 * Report generators — daily summary, weekly and monthly reports.
 *
 * These are pure functions over REAL aggregates (the same shape the
 * analyst takes). They produce report objects the routes layer can store
 * or return; they never fetch data and never invent numbers. Any section
 * whose data is missing is marked DATA INSUFFICIENT in the report.
 *
 * Aggregate shape (totals + breakdowns, as produced by utils/analytics —
 * see ai/README.md for the expected interface):
 *   {
 *     period: { start, end },
 *     sales: { totals: { units, royalty, currency }, byBook: [...], byMarketplace: [...] },
 *     ads: { totals: { spend, sales, orders, clicks, impressions }, byCampaign: [...] },
 *     finance: { totalRoyalty, totalSpend, profit, currency }
 *   }
 */

import { analyze } from './analyst.js';

function sum(rows, field) {
  return (rows ?? []).reduce((s, r) => s + (Number(r[field]) || 0), 0);
}

function topBy(rows, field, n = 5) {
  return [...(rows ?? [])].sort((a, b) => (b[field] ?? 0) - (a[field] ?? 0)).slice(0, n);
}

function baseReport(kind, aggregates, period) {
  return {
    kind,
    period: period ?? aggregates.period ?? null,
    generatedAt: new Date().toISOString(),
    totals: {
      units: aggregates.sales?.totals?.units ?? null,
      royalty: aggregates.sales?.totals?.royalty ?? null,
      adSpend: aggregates.ads?.totals?.spend ?? null,
      adSales: aggregates.ads?.totals?.sales ?? null,
      orders: aggregates.ads?.totals?.orders ?? null,
      profit: aggregates.finance?.profit ??
        (aggregates.sales?.totals?.royalty != null && aggregates.ads?.totals?.spend != null
          ? +(aggregates.sales.totals.royalty - aggregates.ads.totals.spend).toFixed(2)
          : null),
      currency: aggregates.sales?.totals?.currency ?? aggregates.finance?.currency ?? 'USD',
    },
    missingData: [],
  };
}

function addMissing(report, aggregates) {
  if (!aggregates.sales?.byBook?.length) report.missingData.push('sales: no KDP sales data for this period');
  if (!aggregates.ads?.byCampaign?.length) report.missingData.push('ads: no Amazon Ads data for this period');
  if (aggregates.finance == null) report.missingData.push('finance: no finance totals for this period');
  return report;
}

/** One-day snapshot: totals + top books + worst campaigns + analyst notes. */
export function dailySummary(aggregates = {}, period = null) {
  const report = addMissing(baseReport('daily', aggregates, period), aggregates);
  const books = aggregates.sales?.byBook ?? [];
  const campaigns = aggregates.ads?.byCampaign ?? [];
  report.topBooks = topBy(books, 'royalty', 5).map((b) => ({ title: b.title, asin: b.asin, units: b.units, royalty: b.royalty }));
  report.topCampaignsBySales = topBy(campaigns, 'sales', 5).map((c) => ({ campaignName: c.campaignName, spend: c.spend, sales: c.sales, orders: c.orders }));
  report.worstCampaigns = campaigns
    .filter((c) => (c.sales ?? 0) === 0 && (c.spend ?? 0) > 0)
    .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0))
    .slice(0, 5)
    .map((c) => ({ campaignName: c.campaignName, spend: c.spend, clicks: c.clicks }));
  report.acos = report.totals.adSales > 0 && report.totals.adSpend != null
    ? +((report.totals.adSpend / report.totals.adSales) * 100).toFixed(1)
    : null;
  const analysis = analyze(aggregates);
  report.recommendations = analysis.recommendations;
  report.dataInsufficient = analysis.dataInsufficient;
  return report;
}

/** Weekly report: daily summary + week-over-week change + priorities. */
export function weeklyReport(aggregates = {}, previousAggregates = null, period = null) {
  const report = dailySummary({ ...aggregates, previousPeriod: previousAggregates ? { sales: previousAggregates.sales } : undefined }, period);
  report.kind = 'weekly';
  const cur = aggregates.sales?.totals ?? {};
  const prev = previousAggregates?.sales?.totals ?? {};
  report.weekOverWeek = {
    royaltyChangePct: prev.royalty != null && cur.royalty != null && prev.royalty !== 0
      ? +(((cur.royalty - prev.royalty) / prev.royalty) * 100).toFixed(1)
      : null,
    unitsChangePct: prev.units != null && cur.units != null && prev.units !== 0
      ? +(((cur.units - prev.units) / prev.units) * 100).toFixed(1)
      : null,
    spendChangePct: (previousAggregates?.ads?.totals?.spend != null && aggregates.ads?.totals?.spend != null && previousAggregates.ads.totals.spend !== 0)
      ? +(((aggregates.ads.totals.spend - previousAggregates.ads.totals.spend) / previousAggregates.ads.totals.spend) * 100).toFixed(1)
      : null,
    previousPeriod: previousAggregates?.period ?? null,
    note: previousAggregates == null ? 'DATA INSUFFICIENT: no previous-week aggregates supplied, so no change can be computed.' : null,
  };
  report.byMarketplace = (aggregates.sales?.byMarketplace ?? []).map((m) => ({
    marketplace: m.marketplace, units: m.units, royalty: m.royalty,
  }));
  return report;
}

/** Monthly report: weekly structure + full book/campaign tables + totals. */
export function monthlyReport(aggregates = {}, previousAggregates = null, period = null) {
  const report = weeklyReport(aggregates, previousAggregates, period);
  report.kind = 'monthly';
  report.allBooks = (aggregates.sales?.byBook ?? []).map((b) => ({
    title: b.title, asin: b.asin, marketplace: b.marketplace, units: b.units, royalty: b.royalty, kenpRead: b.kenpRead ?? null,
  }));
  report.allCampaigns = (aggregates.ads?.byCampaign ?? []).map((c) => ({
    campaignName: c.campaignName, spend: c.spend, sales: c.sales, orders: c.orders, clicks: c.clicks, impressions: c.impressions,
    acos: c.sales > 0 ? +((c.spend / c.sales) * 100).toFixed(1) : (c.spend > 0 ? 'no sales' : null),
  }));
  report.totals.totalKenpRead = sum(aggregates.sales?.byBook, 'kenpRead');
  return report;
}

/** Human-readable plain-text rendering of a report (for email/notification). */
export function renderText(report) {
  const t = report.totals;
  const lines = [
    `KDP Intelligence — ${report.kind} report (${report.period?.start ?? '?'} to ${report.period?.end ?? '?'})`,
    `Units sold: ${t.units ?? 'n/a'} | Royalty: ${t.royalty ?? 'n/a'} ${t.currency} | Ad spend: ${t.adSpend ?? 'n/a'} | Ad sales: ${t.adSales ?? 'n/a'} | Profit: ${t.profit ?? 'n/a'} ${t.currency}`,
    report.acos != null ? `Blended ACOS: ${report.acos}%` : 'Blended ACOS: n/a (no ad sales data)',
    '',
    'Top books:',
    ...(report.topBooks ?? []).map((b) => `  - ${b.title}: ${b.units ?? 0} units, ${b.royalty ?? 0} royalty`),
    '',
    'Recommendations:',
    ...(report.recommendations ?? []).map((r) => `  - ${r.recommendation} [confidence: ${r.confidence}]`),
  ];
  if (report.missingData?.length) lines.push('', 'Missing data:', ...report.missingData.map((m) => `  - ${m}`));
  if (report.dataInsufficient?.length) lines.push('', 'Could not answer:', ...report.dataInsufficient.map((m) => `  - ${m}`));
  return lines.join('\n');
}

export default { dailySummary, weeklyReport, monthlyReport, renderText };
