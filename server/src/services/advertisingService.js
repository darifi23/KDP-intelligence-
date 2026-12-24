import Campaign from '../models/Campaign.js';
import AdDailyMetric from '../models/AdDailyMetric.js';
import KeywordTarget from '../models/KeywordTarget.js';
import SearchTerm from '../models/SearchTerm.js';
import { parsePagination, buildMeta, parseDateRange } from '../utils/pagination.js';
import { fromDecimal128 } from '../utils/money.js';
import { aggregateAdMetrics } from '../utils/analytics.js';

function baseFilter(workspaceId, query = {}) {
  const f = { workspaceId };
  if (query.marketplace) f.marketplace = query.marketplace;
  return f;
}
export async function listCampaigns(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = baseFilter(workspaceId, query);
  if (query.status) filter.status = query.status;
  if (query.type) filter.type = query.type;
  const [items, total] = await Promise.all([
    Campaign.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Campaign.countDocuments(filter),
  ]);
  // Join aggregated daily metrics so each campaign row shows its real
  // impressions/clicks/spend/sales/orders for the selected period.
  // Campaign documents themselves store no metrics — without this join
  // the Advertising table showed zeros while summary cards (from
  // AdDailyMetric) showed the true totals.
  const metricFilter = baseFilter(workspaceId, query);
  const dr = parseDateRange(query);
  if (dr) metricFilter.date = dr;
  if (items.length) metricFilter.campaignId = { $in: items.map((c) => c._id) };
  const metricRows = items.length ? await AdDailyMetric.find(metricFilter).lean() : [];
  const byCampaign = new Map();
  for (const r of metricRows) {
    const k = String(r.campaignId);
    const agg = byCampaign.get(k) || { impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0 };
    agg.impressions += r.impressions ?? 0;
    agg.clicks += r.clicks ?? 0;
    agg.spend += fromDecimal128(r.spend) ?? 0;
    agg.sales += fromDecimal128(r.sales) ?? 0;
    agg.orders += r.orders ?? 0;
    byCampaign.set(k, agg);
  }
  const enriched = items.map((c) => ({
    ...c,
    ...(byCampaign.get(String(c._id)) || { impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0 }),
  }));
  return { items: enriched, meta: buildMeta({ page, limit, total }) };
}
export async function adMetrics(workspaceId, query = {}) {
  const filter = baseFilter(workspaceId, query);
  if (query.campaignId) filter.campaignId = query.campaignId;
  const dr = parseDateRange(query);
  if (dr) filter.date = dr;
  const rows = await AdDailyMetric.find(filter).lean();
  const plain = rows.map((r) => ({
    impressions: r.impressions ?? 0, clicks: r.clicks ?? 0,
    spend: fromDecimal128(r.spend) ?? 0, sales: fromDecimal128(r.sales) ?? 0, orders: r.orders ?? 0,
  }));
  const totals = aggregateAdMetrics(plain);
  // Per-campaign breakdown
  const byCampaign = {};
  for (const r of rows) {
    const k = String(r.campaignId || 'unknown');
    byCampaign[k] = byCampaign[k] || { impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0 };
    byCampaign[k].impressions += r.impressions ?? 0;
    byCampaign[k].clicks += r.clicks ?? 0;
    byCampaign[k].spend += fromDecimal128(r.spend) ?? 0;
    byCampaign[k].sales += fromDecimal128(r.sales) ?? 0;
    byCampaign[k].orders += r.orders ?? 0;
  }
  const campaigns = Object.entries(byCampaign).map(([campaignId, v]) => ({ campaignId, ...aggregateAdMetrics([v]) }));
  return { totals, campaigns, recordCount: rows.length };
}
export async function listKeywords(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = baseFilter(workspaceId, query);
  if (query.campaignId) filter.campaignId = query.campaignId;
  if (query.status) filter.status = query.status;
  if (query.search) filter.text = { $regex: query.search, $options: 'i' };
  const [items, total] = await Promise.all([
    KeywordTarget.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    KeywordTarget.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function listSearchTerms(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = baseFilter(workspaceId, query);
  if (query.campaignId) filter.campaignId = query.campaignId;
  const dr = parseDateRange(query);
  if (dr) filter.date = dr;
  if (query.search) filter.term = { $regex: query.search, $options: 'i' };
  const [items, total] = await Promise.all([
    SearchTerm.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    SearchTerm.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export default { listCampaigns, adMetrics, listKeywords, listSearchTerms };
