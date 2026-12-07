import Trend from '../models/Trend.js';
import TrendSnapshot from '../models/TrendSnapshot.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';
import { ApiError } from '../utils/errors.js';

export async function listTrends(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };
  if (query.status) filter.status = query.status;
  if (query.marketplace) filter.marketplace = query.marketplace;
  if (query.search) filter.name = { $regex: query.search, $options: 'i' };
  const [items, total] = await Promise.all([
    Trend.find(filter).sort({ score: -1 }).skip(skip).limit(limit).lean(),
    Trend.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function getTrend(workspaceId, id) {
  const trend = await Trend.findOne({ _id: id, workspaceId }).lean();
  if (!trend) throw ApiError.notFound('Trend not found');
  const snapshots = await TrendSnapshot.find({ trendId: id, workspaceId }).sort({ date: 1 }).limit(90).lean();
  return { ...trend, snapshots };
}
export async function opportunities(workspaceId, query = {}) {
  const limit = Math.min(20, Math.max(1, parseInt(query.limit, 10) || 10));
  const items = await Trend.find({ workspaceId, status: { $in: ['rising', 'opportunity'] } }).sort({ score: -1 }).limit(limit).lean();
  return { items, count: items.length, hasData: items.length > 0 };
}
export default { listTrends, getTrend, opportunities };
