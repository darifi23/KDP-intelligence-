import Competitor from '../models/Competitor.js';
import CompetitorSnapshot from '../models/CompetitorSnapshot.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';
import { ApiError } from '../utils/errors.js';

export async function listCompetitors(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };
  if (query.marketplace) filter.marketplace = query.marketplace;
  if (query.nicheId) filter.nicheId = query.nicheId;
  if (query.search) filter.$or = [{ title: { $regex: query.search, $options: 'i' } }, { asin: query.search.toUpperCase() }];
  const [items, total] = await Promise.all([
    Competitor.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Competitor.countDocuments(filter),
  ]);
  // Attach latest snapshot per competitor
  const withSnapshots = await Promise.all(items.map(async (c) => {
    const latest = await CompetitorSnapshot.findOne({ competitorId: c._id, workspaceId }).sort({ date: -1 }).lean();
    return { ...c, latestSnapshot: latest || null };
  }));
  return { items: withSnapshots, meta: buildMeta({ page, limit, total }) };
}
export async function createCompetitor(workspaceId, data) {
  const existing = await Competitor.findOne({ workspaceId, asin: data.asin.toUpperCase(), marketplace: data.marketplace || 'amazon.com' });
  if (existing) throw ApiError.conflict('This competitor ASIN is already tracked in this workspace', 'DUPLICATE_COMPETITOR');
  return Competitor.create({ ...data, workspaceId, asin: data.asin.toUpperCase() });
}
export async function getCompetitor(workspaceId, id) {
  const c = await Competitor.findOne({ _id: id, workspaceId }).lean();
  if (!c) throw ApiError.notFound('Competitor not found');
  const snapshots = await CompetitorSnapshot.find({ competitorId: id, workspaceId }).sort({ date: -1 }).limit(90).lean();
  return { ...c, snapshots };
}
export async function updateCompetitor(workspaceId, id, data) {
  const c = await Competitor.findOneAndUpdate({ _id: id, workspaceId }, data, { new: true, runValidators: true });
  if (!c) throw ApiError.notFound('Competitor not found');
  return c;
}
export async function deleteCompetitor(workspaceId, id) {
  const c = await Competitor.findOneAndDelete({ _id: id, workspaceId });
  if (!c) throw ApiError.notFound('Competitor not found');
  return c;
}
export async function compareCompetitors(workspaceId, query = {}) {
  const { items } = await listCompetitors(workspaceId, query);
  return items.map((c) => ({ ...c, price: c.latestSnapshot?.price ?? c.price, rating: c.latestSnapshot?.rating ?? c.rating, reviews: c.latestSnapshot?.reviewCount ?? c.reviewCount, bsr: c.latestSnapshot?.bsr ?? c.bsr }));
}
export default { listCompetitors, createCompetitor, getCompetitor, updateCompetitor, deleteCompetitor, compareCompetitors };
