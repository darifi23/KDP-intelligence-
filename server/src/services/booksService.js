import Book from '../models/Book.js';
import SalesRecord from '../models/SalesRecord.js';
import RoyaltyRecord from '../models/RoyaltyRecord.js';
import AdDailyMetric from '../models/AdDailyMetric.js';
import { parseDateRange } from '../utils/pagination.js';
import { fromDecimal128, round2 } from '../utils/money.js';
import { ApiError } from '../utils/errors.js';
import { toDecimal128 } from '../utils/money.js';
import { parsePagination, buildMeta, parseSort } from '../utils/pagination.js';

export async function listBooks(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };
  if (query.status) filter.status = query.status;
  if (query.format) filter.format = query.format;
  if (query.marketplace) filter.marketplace = query.marketplace;
  if (query.search) filter.$text = { $search: query.search };
  const sort = parseSort(query, ['title', 'createdAt', 'publishedAt'], { createdAt: -1 });
  const [items, total] = await Promise.all([
    Book.find(filter).sort(sort).skip(skip).limit(limit).lean(), Book.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function getBook(workspaceId, id) {
  const book = await Book.findOne({ _id: id, workspaceId }).lean();
  if (!book) throw ApiError.notFound('Book not found');
  return book;
}
export async function createBook(workspaceId, data) {
  const payload = { ...data, workspaceId };
  if (payload.price !== undefined) payload.price = toDecimal128(payload.price);
  return Book.create(payload);
}
export async function updateBook(workspaceId, id, data) {
  const payload = { ...data };
  if (payload.price !== undefined) payload.price = toDecimal128(payload.price);
  const book = await Book.findOneAndUpdate({ _id: id, workspaceId }, payload, { new: true, runValidators: true });
  if (!book) throw ApiError.notFound('Book not found');
  return book;
}
export async function deleteBook(workspaceId, id) {
  const book = await Book.findOneAndDelete({ _id: id, workspaceId });
  if (!book) throw ApiError.notFound('Book not found');
  return book;
}
export async function getBookPerformance(workspaceId, id, query = {}) {
  const book = await Book.findOne({ _id: id, workspaceId }).lean();
  if (!book) throw ApiError.notFound('Book not found');
  const dr = parseDateRange(query);
  const dateFilter = dr ? { date: dr } : {};
  const byAsin = { workspaceId, asin: book.asin, ...dateFilter };
  const [sales, royalties, ads] = await Promise.all([
    SalesRecord.find(byAsin).sort({ date: 1 }).lean(),
    RoyaltyRecord.find(byAsin).sort({ date: 1 }).lean(),
    AdDailyMetric.find({ workspaceId, ...(book.asin ? {} : {}), ...dateFilter }).lean(),
  ]);
  const byDate = {};
  const add = (d, patch) => {
    const key = new Date(d).toISOString().slice(0, 10);
    byDate[key] = byDate[key] || { date: key, units: 0, revenue: 0, royalty: 0, adSpend: 0 };
    Object.assign(byDate[key], { units: byDate[key].units + (patch.units ?? 0), revenue: round2((byDate[key].revenue ?? 0) + (patch.revenue ?? 0)), royalty: round2((byDate[key].royalty ?? 0) + (patch.royalty ?? 0)), adSpend: round2((byDate[key].adSpend ?? 0) + (patch.adSpend ?? 0)) });
  };
  for (const r of sales) add(r.date, { units: r.units ?? 0, revenue: fromDecimal128(r.grossRevenue) ?? 0 });
  for (const r of royalties) add(r.date, { royalty: fromDecimal128(r.royalty) ?? 0 });
  // Ad metrics are campaign-day grain; attribute only rows whose campaign targets this book is not
  // stored, so adSpend is reported at workspace level only when the book has no asin filter match.
  const series = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
  const summary = {
    units: series.reduce((a, r) => a + r.units, 0),
    revenue: round2(series.reduce((a, r) => a + r.revenue, 0)) ?? 0,
    royalties: round2(series.reduce((a, r) => a + r.royalty, 0)) ?? 0,
    adSpend: round2(ads.reduce((a, r) => a + (fromDecimal128(r.spend) ?? 0), 0)) ?? 0,
  };
  return { series, summary };
}
export default { listBooks, getBook, createBook, updateBook, deleteBook, getBookPerformance };
