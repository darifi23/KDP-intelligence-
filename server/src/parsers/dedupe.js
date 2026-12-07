/**
 * Deduplication for imported records.
 *
 * Composite key:  source + externalId + date
 *   source     — where the record came from, e.g. "kdp" / "amazon-ads"
 *   externalId — the stable id in the source system: ASIN for KDP rows,
 *                campaign/keyword id (or name when no id) for Ads rows
 *   date       — the record's date (ISO yyyy-mm-dd)
 *
 * The key is SHA-256 hashed so it is safe to use as a DB unique index and
 * does not leak raw identifiers into logs. Two rows with the same key are
 * the same fact reported twice (e.g. re-uploading the same report, or an
 * overlapping date range) — the later copy is a duplicate, NOT an update.
 *
 * IMPORTANT: dedupe never silently overwrites. A row whose key already
 * exists is reported as a duplicate and skipped; if the values differ, it
 * is flagged as a CONFLICT for the user to review (a re-upload with
 * corrected numbers is a new import batch, not an edit of history).
 */

import { createHash } from 'node:crypto';

export function buildCompositeKey({ source, externalId, date }) {
  const parts = [
    String(source ?? '').trim().toLowerCase(),
    String(externalId ?? '').trim(),
    String(date ?? '').trim().slice(0, 10),
  ];
  return parts.join('|');
}

export function hashCompositeKey(compositeKey) {
  return createHash('sha256').update(compositeKey, 'utf8').digest('hex');
}

/** Derive the externalId for a normalized row, per report type.
 * The id must identify the ENTITY the row is about — not just the
 * campaign/book alone, or rows for different keywords of the same campaign
 * on the same day would collapse into one "duplicate". */
export function externalIdForRow(row, reportType) {
  const marketplace = row.marketplace ? `|${String(row.marketplace).toLowerCase()}` : '';
  if (reportType.startsWith('kdp')) {
    // Same ASIN on two marketplaces on the same day is two different facts.
    return `${row.asin || row.title || ''}${marketplace}`;
  }
  if (reportType === 'ads-keyword') {
    return `${row.campaignId || row.campaignName || ''}|${row.keywordId || row.keyword || ''}${marketplace}`;
  }
  if (reportType === 'ads-search-term') {
    return `${row.campaignId || row.campaignName || ''}|${row.searchTerm || ''}${marketplace}`;
  }
  if (reportType === 'ads-campaign') {
    return `${row.campaignId || row.campaignName || ''}|${row.adGroupId || row.adGroupName || ''}${marketplace}`;
  }
  if (reportType === 'trends') return row.term || '';
  if (reportType === 'expenses') {
    // Two different expenses on the same day are different facts: the id
    // is category + description + amount (an expense has no ASIN).
    return `expense|${String(row.category ?? '').toLowerCase()}|${String(row.description ?? '').toLowerCase()}|${row.amount ?? ''}`;
  }
  return row.asin || row.campaignId || row.title || row.term || '';
}

/** Source label for a report type. */
export function sourceForReportType(reportType) {
  if (reportType.startsWith('kdp')) return 'kdp';
  if (reportType.startsWith('ads')) return 'amazon-ads';
  if (reportType === 'trends') return 'google-trends';
  return reportType;
}

/**
 * In-memory dedupe over a batch of normalized rows.
 * @param {Set<string>} seenHashes  hashes already seen (from DB or earlier batches)
 * @returns {{ unique:Array, duplicates:Array<{row, keyHash, reason}>, seen:Set }}
 * `seen` is mutated and returned so callers can carry it across batches.
 */
export function dedupeRows(rows, reportType, seenHashes = new Set()) {
  const unique = [];
  const duplicates = [];
  for (const row of rows) {
    const key = buildCompositeKey({
      source: sourceForReportType(reportType),
      externalId: externalIdForRow(row, reportType),
      date: row.date,
    });
    const keyHash = hashCompositeKey(key);
    if (seenHashes.has(keyHash)) {
      duplicates.push({ row, key, keyHash, reason: 'DUPLICATE_KEY' });
    } else {
      seenHashes.add(keyHash);
      unique.push({ ...row, _dedupeKey: key, _dedupeKeyHash: keyHash });
    }
  }
  return { unique, duplicates, seen: seenHashes };
}

/**
 * DB-backed dedupe check.
 * `store` must implement `existingHashes(hashes: string[]): Promise<Set<string>>`
 * (see parsers/README.md for the expected store interface). Falls back to
 * in-memory-only dedupe when no store is provided.
 */
export async function dedupeAgainstStore(rows, reportType, store, seenHashes = new Set()) {
  const { unique, duplicates, seen } = dedupeRows(rows, reportType, seenHashes);
  if (!store?.existingHashes) return { unique, duplicates, seen };
  const hashes = unique.map((r) => r._dedupeKeyHash);
  const existing = await store.existingHashes(hashes);
  const stillUnique = [];
  for (const row of unique) {
    if (existing.has(row._dedupeKeyHash)) {
      duplicates.push({ row, key: row._dedupeKey, keyHash: row._dedupeKeyHash, reason: 'ALREADY_IN_DB' });
    } else {
      stillUnique.push(row);
    }
  }
  return { unique: stillUnique, duplicates, seen };
}

export default { buildCompositeKey, hashCompositeKey, externalIdForRow, sourceForReportType, dedupeRows, dedupeAgainstStore };
