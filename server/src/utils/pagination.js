export function parsePagination(query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}
export function buildMeta({ page, limit, total }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 };
}
export function parseDateRange(query = {}) {
  const out = {};
  if (query.startDate) { const d = new Date(query.startDate); if (!Number.isNaN(d)) out.$gte = d; }
  if (query.endDate) { const d = new Date(query.endDate); if (!Number.isNaN(d)) out.$lte = d; }
  return Object.keys(out).length ? out : undefined;
}
export function parseSort(query = {}, allowed = [], fallback = { createdAt: -1 }) {
  const field = query.sortBy;
  if (!field || !allowed.includes(field)) return fallback;
  const dir = query.sortOrder === 'asc' ? 1 : -1;
  return { [field]: dir };
}
export async function paginate(model, filter, { page, limit, skip, sort = { createdAt: -1 } }) {
  const [items, total] = await Promise.all([
    model.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    model.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export default { parsePagination, buildMeta, parseDateRange, parseSort, paginate };
