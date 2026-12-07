import Keyword from '../models/Keyword.js';
import Niche from '../models/Niche.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';
import { ApiError } from '../utils/errors.js';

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
export default { listKeywords, analyzeResearch, listNiches, createKeyword, getKeyword, deleteKeyword };
