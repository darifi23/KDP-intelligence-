import Keyword from '../models/Keyword.js';
import KeywordDailyMetric from '../models/KeywordDailyMetric.js';
import Niche from '../models/Niche.js';
import { parsePagination, buildMeta, parseDateRange } from '../utils/pagination.js';
import { ApiError } from '../utils/errors.js';

/**
 * Pure helpers for daily keyword metrics (no DB) — the upsert/dedupe key.
 * `normalizeDailyMetric` canonicalizes a metric so the same keyword +
 * marketplace + calendar day always maps to one row: keyword lowercased
 * and trimmed, date truncated to UTC midnight.
 */
export function normalizeDailyMetric({ keyword, marketplace = 'amazon.com', date } = {}) {
  const text = String(keyword || '').trim().toLowerCase();
  if (!text) throw ApiError.badRequest('keyword is required');
  const d = date ? new Date(date) : new Date();
  if (Number.isNaN(d.getTime())) throw ApiError.badRequest('date is invalid');
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  return { keyword: text, marketplace: marketplace || 'amazon.com', date: day };
}

export function dailyMetricFilter(workspaceId, { keyword, marketplace, date } = {}) {
  const norm = normalizeDailyMetric({ keyword, marketplace, date });
  return { workspaceId, ...norm };
}

// Research analysis is intentionally honest: without imported / synced keyword
// data there is nothing to analyse. The AI/research agent owns scoring models;
// this service only aggregates what is already stored.
export async function listKeywords(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };
  if (query.marketplace) filter.marketplace = query.marketplace;
  if (query.competition) filter.competition = query.competition;
  if (query.search) filter.text = { $regex: query.search, $options: 'i' };
  const [items, total] = await Promise.all([
    Keyword.find(filter).sort({ searchVolume: -1 }).skip(skip).limit(limit).lean(),
    Keyword.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function analyzeResearch(workspaceId, { keyword, marketplace }) {
  if (!keyword) throw ApiError.badRequest('keyword is required');
  const stored = await Keyword.findOne({ workspaceId, text: keyword.toLowerCase(), ...(marketplace ? { marketplace } : {}) }).lean();
  const niches = await Niche.find({ workspaceId }).limit(10).lean();
  if (!stored) {
    return { keyword, marketplace: marketplace || 'amazon.com', hasData: false, message: 'No keyword data stored for this term yet. Import keyword data or connect a research source first.', stored: null, niches };
  }
  return { keyword: stored.text, marketplace: stored.marketplace, hasData: true, stored, niches };
}
export async function listNiches(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const [items, total] = await Promise.all([
    Niche.find({ workspaceId }).sort({ opportunityScore: -1 }).skip(skip).limit(limit).lean(),
    Niche.countDocuments({ workspaceId }),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function createKeyword(workspaceId, data) {
  const text = String(data.keyword || data.text || '').trim().toLowerCase();
  if (!text) throw ApiError.badRequest('keyword is required');
  const existing = await Keyword.findOne({ workspaceId, text, marketplace: data.marketplace || 'amazon.com' });
  if (existing) throw ApiError.conflict('This keyword is already tracked', 'DUPLICATE_KEYWORD');
  return Keyword.create({ workspaceId, text, marketplace: data.marketplace || 'amazon.com', searchVolume: data.searchVolume, competition: ['low','medium','high'].includes(data.competition) ? data.competition : 'unknown', source: 'manual' });
}
export async function getKeyword(workspaceId, id) {
  const k = await Keyword.findOne({ _id: id, workspaceId }).lean();
  if (!k) throw ApiError.notFound('Keyword not found');
  return k;
}
export async function deleteKeyword(workspaceId, id) {
  const k = await Keyword.findOneAndDelete({ _id: id, workspaceId });
  if (!k) throw ApiError.notFound('Keyword not found');
  return k;
}

/**
 * Record (upsert) one day of metrics for a keyword. Same workspace +
 * keyword + marketplace + calendar day updates the existing row instead
 * of creating a duplicate (unique compound index on KeywordDailyMetric).
 * Returns the stored row plus `created` so callers can tell insert vs update.
 */
export async function recordKeywordDailyMetric(workspaceId, data = {}) {
  const norm = normalizeDailyMetric(data);
  const update = {
    $set: {
      workspaceId,
      ...norm,
      ...(data.demandEstimate != null ? { demandEstimate: data.demandEstimate } : {}),
      ...(data.competition ? { competition: data.competition } : {}),
      ...(data.trendDirection ? { trendDirection: data.trendDirection } : {}),
      ...(data.source ? { source: data.source } : {}),
      ...(data.confidence ? { confidence: data.confidence } : {}),
    },
  };
  const doc = await KeywordDailyMetric.findOneAndUpdate(
    { workspaceId, ...norm },
    update,
    { upsert: true, new: true, runValidators: true },
  );
  const created = doc.createdAt && doc.updatedAt
    ? doc.createdAt.getTime() === doc.updatedAt.getTime()
    : false;
  return { metric: doc.toObject(), created };
}

/**
 * Daily metric history for one keyword (+ marketplace) over a date range.
 * `keyword` may be a Keyword id or the keyword text itself.
 */
export async function getKeywordHistory(workspaceId, { keyword, keywordId, marketplace, from, to } = {}) {
  let text = keyword;
  let market = marketplace;
  if (keywordId) {
    const k = await Keyword.findOne({ _id: keywordId, workspaceId }).lean();
    if (!k) throw ApiError.notFound('Keyword not found');
    text = k.text;
    market = market || k.marketplace;
  }
  if (!text) throw ApiError.badRequest('keyword is required');
  const norm = normalizeDailyMetric({ keyword: text, marketplace: market });
  const filter = { workspaceId, keyword: norm.keyword, marketplace: norm.marketplace };
  const range = parseDateRange({ startDate: from, endDate: to });
  if (range) filter.date = range;
  const metrics = await KeywordDailyMetric.find(filter).sort({ date: 1 }).lean();
  return {
    keyword: norm.keyword,
    marketplace: norm.marketplace,
    from: range?.$gte ? range.$gte.toISOString().slice(0, 10) : null,
    to: range?.$lte ? range.$lte.toISOString().slice(0, 10) : null,
    count: metrics.length,
    hasData: metrics.length > 0,
    metrics,
  };
}
export default { listKeywords, analyzeResearch, listNiches, createKeyword, getKeyword, deleteKeyword, recordKeywordDailyMetric, getKeywordHistory, normalizeDailyMetric, dailyMetricFilter };
