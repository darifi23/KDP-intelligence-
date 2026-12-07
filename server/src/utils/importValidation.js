// Column-mapping + duplicate-detection helpers for KDP CSV/XLSX imports.
// Pure functions (no DB) so they are unit-testable. The actual file parsing
// lives in src/parsers/ (owned by another agent); this module only validates
// headers/rows once parsed.
export const REQUIRED_COLUMNS = {
  sales: ['date', 'asin', 'units', 'royalty'],
  royalties: ['date', 'asin', 'royalty'],
  kenp: ['date', 'asin', 'kenp_pages'],
  advertising: ['date', 'campaign', 'impressions', 'clicks', 'spend'],
  expenses: ['date', 'amount', 'category'],
};
const ALIASES = {
  date: ['date', 'reporting date', 'day'],
  asin: ['asin', 'asin/id', 'book asin'],
  title: ['title', 'book title'],
  units: ['units', 'units sold', 'net units sold', 'quantity'],
  royalty: ['royalty', 'royalties', 'royalty amount', 'estimated royalty'],
  kenp_pages: ['kenp pages', 'kenp_pages', 'kenp pages read', 'pages read'],
  campaign: ['campaign', 'campaign name'],
  impressions: ['impressions'],
  clicks: ['clicks'],
  spend: ['spend', 'cost', 'ad spend'],
  sales: ['sales', 'attributed sales', '7-day total sales'],
  orders: ['orders', '7-day total orders'],
  amount: ['amount', 'total'],
  category: ['category', 'type'],
  currency: ['currency', 'currency code'],
  marketplace: ['marketplace', 'market'],
};
export function normalizeHeader(h) {
  return String(h ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}
export function mapColumns(headers = []) {
  const normalized = headers.map(normalizeHeader);
  const mapping = {};
  for (const [canonical, aliases] of Object.entries(ALIASES)) {
    const idx = normalized.findIndex((h) => aliases.includes(h));
    if (idx !== -1) mapping[canonical] = headers[idx];
  }
  return mapping;
}
export function validateColumns(kind, headers = []) {
  const required = REQUIRED_COLUMNS[kind] || [];
  const mapping = mapColumns(headers);
  const missing = required.filter((c) => !(c in mapping));
  return { valid: missing.length === 0, missing, mapping };
}
export function rowKey(row) {
  return [row.date, row.asin, row.marketplace || '', row.type || ''].join('|');
}
export function findDuplicates(rows = []) {
  const seen = new Map();
  const duplicates = [];
  rows.forEach((row, index) => {
    const key = rowKey(row);
    if (seen.has(key)) duplicates.push({ index, key, firstIndex: seen.get(key), row });
    else seen.set(key, index);
  });
  return duplicates;
}
export function dedupeRows(rows = []) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = rowKey(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export default { mapColumns, validateColumns, findDuplicates, dedupeRows, REQUIRED_COLUMNS };
