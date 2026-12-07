// Royalty double-counting rule — the SINGLE place this rule lives.
//
// THE RULE
// --------
// A royalty for a given (book, marketplace, period) must be counted ONCE.
// Two sources can report the same royalty:
//   - RoyaltyRecord — from a KDP monthly royalty / payment report. This is
//     the authoritative, finalized figure for the period.
//   - SalesRecord.royalty — the per-sale royalty from a KDP sales report.
//     This is an ESTIMATE of the same money, reported at daily grain.
// When RoyaltyRecord rows exist for a (book, marketplace, period), totals
// prefer RoyaltyRecord and must NOT also add SalesRecord.royalty for the
// same book / marketplace / period. When no RoyaltyRecord exists for that
// period, SalesRecord.royalty may count, as an estimate.
//
// PERIOD GRANULARITY
// ------------------
// Royalty reports are monthly, sales reports are daily, so the two sources
// never share an exact date. The "period" here is therefore the calendar
// month (YYYY-MM) of the record's date. A RoyaltyRecord dated any day of a
// month covers that whole (book, marketplace, month): every SalesRecord
// for the same book + marketplace in that month is superseded.
//
// BOOK IDENTITY
// -------------
// Prefer ASIN (upper-cased); fall back to bookId, then title, so rows that
// only carry a title still dedupe against each other.
//
// This module is PURE (no DB, no Decimal128): callers pass plain numbers
// (convert with fromDecimal128 first) and get plain numbers back.
// dashboardService, salesService, financeService and ai/buildAggregates all
// use these helpers — do not re-implement the rule inline anywhere else.

export function royaltyPeriodKey(date) {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function royaltyBookKey(row) {
  if (row.asin) return String(row.asin).toUpperCase();
  if (row.bookId) return `book:${String(row.bookId)}`;
  if (row.title) return `title:${String(row.title).toLowerCase()}`;
  return 'unknown';
}

/** Coverage key: book + marketplace + calendar month. */
export function royaltyCoverageKey(row) {
  const marketplace = String(row.marketplace ?? 'amazon.com').toLowerCase();
  return `${royaltyBookKey(row)}|${marketplace}|${royaltyPeriodKey(row.date) ?? 'unknown'}`;
}

/** Set of coverage keys for which an authoritative RoyaltyRecord exists. */
export function buildRoyaltyCoverage(royaltyRows = []) {
  const covered = new Set();
  for (const r of royaltyRows) covered.add(royaltyCoverageKey(r));
  return covered;
}

/** True when a SalesRecord row's royalty is superseded by a RoyaltyRecord. */
export function isRoyaltyCovered(salesRow, covered) {
  const set = covered instanceof Set ? covered : buildRoyaltyCoverage(covered);
  return set.has(royaltyCoverageKey(salesRow));
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Deduplicated royalty totals for a set of rows.
 * @param {Array} salesRows   plain rows { asin?, bookId?, title?, marketplace?, date, royalty:number }
 * @param {Array} royaltyRows plain rows { asin?, bookId?, title?, marketplace?, date, royalty:number, status? }
 * @returns {{
 *   total, royaltyRecordTotal, salesEstimatedTotal,
 *   salesSupersededTotal, salesSupersededCount,
 *   finalizedTotal, estimatedRoyaltyTotal, coveredKeys:number
 * }}
 */
export function computeRoyaltyTotals(salesRows = [], royaltyRows = []) {
  const covered = buildRoyaltyCoverage(royaltyRows);
  let royaltyRecordTotal = 0;
  let finalizedTotal = 0;
  let estimatedRoyaltyTotal = 0;
  for (const r of royaltyRows) {
    const v = num(r.royalty);
    royaltyRecordTotal += v;
    // 'paid' is finalized money that already landed; 'estimated' is not.
    if (r.status === 'finalized' || r.status === 'paid') finalizedTotal += v;
    else estimatedRoyaltyTotal += v;
  }
  let salesEstimatedTotal = 0;
  let salesSupersededTotal = 0;
  let salesSupersededCount = 0;
  for (const r of salesRows) {
    const v = num(r.royalty);
    if (covered.has(royaltyCoverageKey(r))) {
      salesSupersededTotal += v;
      salesSupersededCount += 1;
    } else {
      salesEstimatedTotal += v;
    }
  }
  return {
    total: round2(royaltyRecordTotal + salesEstimatedTotal),
    royaltyRecordTotal: round2(royaltyRecordTotal),
    salesEstimatedTotal: round2(salesEstimatedTotal),
    salesSupersededTotal: round2(salesSupersededTotal),
    salesSupersededCount,
    finalizedTotal: round2(finalizedTotal),
    estimatedRoyaltyTotal: round2(estimatedRoyaltyTotal),
    coveredKeys: covered.size,
  };
}

export default { royaltyPeriodKey, royaltyBookKey, royaltyCoverageKey, buildRoyaltyCoverage, isRoyaltyCovered, computeRoyaltyTotals };
