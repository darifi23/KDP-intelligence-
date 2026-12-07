/**
 * Import pipeline — the spine of every import in KDP Intelligence.
 *
 * Stages (every record passes through all of them, in order):
 *   1. External Source  — where the file came from (kdp / amazon-ads / trends)
 *   2. Connector        — the adapter that produced the file (see integrations/)
 *   3. Ingestion        — parse the file (CSV streaming / XLSX) into raw rows
 *   4. Raw              — the raw record is PRESERVED verbatim with the batch
 *   5. Validation       — per-row validation, errors collected (never thrown)
 *   6. Normalization    — column mapping + value coercion to canonical fields
 *   7. Deduplication    — source+externalId+date composite key (see dedupe.js)
 *   8. Analytics        — derived metrics (ACOS, royalty totals, CTR...) per row
 *   9. DB               — persist via the injected store (or dry-run / preview)
 *
 * Traceability: every record carries `_trace = { source, reportType,
 * importBatchId, sourceFileName, rowNumber }` and its raw row is kept, so
 * any number in the app can be traced back to the exact source report and
 * import batch it came from. Reprocessing re-runs stages 5-9 from the
 * stored raw records without re-uploading the file.
 *
 * The pipeline does NOT depend on Mongoose models directly. Persistence
 * goes through an injected `store` (see parsers/README.md for the
 * interface). When no store is given, the pipeline runs in memory and
 * returns the full preview/validation report — that IS the import preview
 * the UI shows before the user confirms.
 */

import { randomUUID } from 'node:crypto';
import { parseCsvStream } from './csvParser.js';
import { parseXlsx } from './xlsxParser.js';
import {
  REPORT_MAPPINGS,
  REPORT_TYPES,
  detectReportType,
  buildColumnMap,
  mapRow,
} from './columnMappings.js';
import { validateRows } from './validators.js';
import { dedupeAgainstStore, sourceForReportType } from './dedupe.js';

export const PIPELINE_STAGES = [
  'source',
  'connector',
  'ingestion',
  'raw',
  'validation',
  'normalization',
  'deduplication',
  'analytics',
  'db',
];

/** Derived metrics computed per normalized row (stage 8). */
export function deriveAnalytics(row, reportType) {
  const derived = {};
  if (reportType.startsWith('ads')) {
    if (row.spend != null && row.sales != null && row.sales > 0) {
      derived.acosComputed = +(row.spend / row.sales * 100).toFixed(2);
    }
    if (row.clicks != null && row.impressions != null && row.impressions > 0) {
      derived.ctrComputed = +(row.clicks / row.impressions * 100).toFixed(2);
    }
    if (row.spend != null && row.clicks != null && row.clicks > 0) {
      derived.cpcComputed = +(row.spend / row.clicks).toFixed(4);
    }
    if (row.sales != null && row.orders != null && row.orders > 0) {
      derived.roasComputed = row.spend != null && row.spend > 0 ? +(row.sales / row.spend).toFixed(2) : null;
    }
    derived.isLosing = derived.acosComputed != null && derived.acosComputed > 100;
    derived.hasClicksNoOrders = (row.clicks ?? 0) > 0 && (row.orders ?? 0) === 0;
  }
  if (reportType.startsWith('kdp')) {
    if (row.royalty != null && row.unitsSold != null && row.unitsSold > 0) {
      derived.royaltyPerUnit = +(row.royalty / row.unitsSold).toFixed(4);
    }
    if (row.kenpRead != null && row.unitsSold != null) {
      derived.kenpPerUnit = row.unitsSold > 0 ? +(row.kenpRead / row.unitsSold).toFixed(1) : null;
    }
  }
  return derived;
}

export class ImportPipeline {
  /**
   * @param {object} options
   * @param {object} [options.store] persistence adapter (see README).
   *        When absent the pipeline is in-memory only (preview/dry-run).
   * @param {object} [options.logger=console]
   */
  constructor({ store = null, logger = console } = {}) {
    this.store = store;
    this.logger = logger;
  }

  /**
   * Run a full import.
   * @param {object} input
   * @param {Buffer|string|Readable} input.file  file content, path or stream
   * @param {'csv'|'xlsx'} [input.format] auto-detected from fileName when omitted
   * @param {string} [input.fileName]
   * @param {string} [input.reportType] auto-detected when omitted
   * @param {string} [input.source] defaults from reportType
   * @param {string} [input.userId] / [input.workspaceId] for traceability
   * @param {boolean} [input.dryRun=false] when true, stages 1-8 run but
   *        nothing is written to the DB (this is the import preview).
   * @param {number} [input.maxRows=0] 0 = unlimited (preview cap for UI)
   * @returns {Promise<ImportResult>} see README for the full shape.
   */
  async run(input) {
    const startedAt = new Date();
    // The caller may supply importBatchId (importService passes the
    // ImportJob _id so the batch id IS the job id). Otherwise a UUID.
    const importBatchId = input.importBatchId ?? randomUUID();
    const format = input.format ?? this.#detectFormat(input.fileName);
    const sourceFileName = input.fileName ?? `upload-${importBatchId}.${format}`;

    const result = {
      importBatchId,
      source: input.source ?? null,
      reportType: input.reportType ?? null,
      sourceFileName,
      format,
      dryRun: Boolean(input.dryRun),
      startedAt: startedAt.toISOString(),
      stages: {},
      columnMap: null,
      detection: null,
      preview: [],
      validationReport: null,
      errorReport: null,
      duplicates: [],
      insertedCount: 0,
      dbSkippedCount: 0,
      skippedCount: 0,
      status: 'pending',
      errors: [],
    };

    try {
      // --- Stage 1-3: Ingestion (parse) ---------------------------------
      const parsed = await this.#ingest(input.file, format, input.maxRows);
      result.stages.ingestion = { rowCount: parsed.rowCount, headers: parsed.headers, parseErrors: parsed.errorCount };

      // --- Report-type detection ------------------------------------------
      if (!result.reportType) {
        result.detection = detectReportType(parsed.headers);
        result.reportType = result.detection.reportType;
        if (!result.reportType) {
          throw Object.assign(new Error(
            'Could not detect the report type from the file headers. ' +
            `Known types: ${REPORT_TYPES.join(', ')}. Please select the report type manually.`,
          ), { code: 'UNKNOWN_REPORT_TYPE', headers: parsed.headers });
        }
      }
      result.source = result.source ?? sourceForReportType(result.reportType);

      // --- Stage 4: Raw — persist the verbatim rows -----------------------
      // The store keeps the raw rows (capped at 10,000 per import) so the
      // import can be reprocessed later without re-uploading the file
      // (see services/importService.js `reprocessImport()`). Dry runs and
      // stores without saveRawRecords() skip this; the import still works.
      if (!result.dryRun && this.store?.saveRawRecords) {
        try {
          const saved = await this.store.saveRawRecords({
            importBatchId,
            reportType: result.reportType,
            sourceFileName,
            rows: parsed.rows,
          });
          result.rawRecordsStored = saved?.stored ?? 0;
          result.rawRecordsTruncated = saved?.truncated ?? false;
          result.rawRecordsTotal = saved?.total ?? parsed.rowCount;
        } catch (err) {
          // Raw storage is traceability, not the import itself: log and
          // continue, but say so honestly on the result.
          this.logger.warn?.(`[importPipeline] raw records could not be stored for batch ${importBatchId}: ${err.message}`);
          result.rawRecordsStored = 0;
          result.rawRecordsTruncated = false;
          result.rawRecordsTotal = parsed.rowCount;
          result.errors.push({ code: 'RAW_STORE_FAILED', message: `Raw rows were not stored (${err.message}); reprocessing this import will not be possible.` });
        }
      }

      // --- Stage 4-6: Raw -> column map -> normalize + validate ----------
      const columnMap = buildColumnMap(result.reportType, parsed.headers);
      result.columnMap = columnMap;
      if (columnMap.missingRequired.length > 0) {
        throw Object.assign(new Error(
          `Missing required columns for ${result.reportType}: ${columnMap.missingRequired.join(', ')}. ` +
          `Unmapped headers in file: ${columnMap.unmapped.join(', ') || 'none'}.`,
        ), { code: 'MISSING_COLUMNS', missingRequired: columnMap.missingRequired, unmapped: columnMap.unmapped });
      }

      const mapped = parsed.rows.map((row) => mapRow(columnMap, row));
      const required = REPORT_MAPPINGS[result.reportType].required;
      const validation = validateRows(mapped, result.reportType, { required });
      result.validationReport = validation.summary;
      result.stages.validation = validation.summary;

      // Error report: invalid rows kept with raw data for download/fix.
      result.errorReport = {
        totalInvalid: validation.invalid.length,
        rows: validation.invalid,
      };

      // --- Stage 7: Deduplication -----------------------------------------
      const seen = new Set();
      if (this.store?.loadSeenHashes) {
        const loaded = await this.store.loadSeenHashes(result.source);
        for (const h of loaded) seen.add(h);
      }
      const deduped = await dedupeAgainstStore(validation.valid, result.reportType, this.store, seen);
      result.duplicates = deduped.duplicates.map((d) => ({
        rowNumber: d.row?.__rowNumber ?? d.row?._raw?.__rowNumber ?? null,
        key: d.key,
        reason: d.reason,
        raw: d.row?._raw ?? d.row,
      }));
      result.skippedCount = result.duplicates.length + validation.invalid.length;
      result.stages.deduplication = { unique: deduped.unique.length, duplicates: result.duplicates.length };

      // --- Stage 8: Analytics (derived metrics) ---------------------------
      const enriched = deduped.unique.map((row) => {
        const { _raw, ...rest } = row;
        return {
          ...rest,
          _derived: deriveAnalytics(row, result.reportType),
          _trace: {
            source: result.source,
            reportType: result.reportType,
            importBatchId,
            sourceFileName,
            rowNumber: row._raw?.__rowNumber ?? row.__rowNumber ?? null,
          },
          _raw: row._raw ?? null,
        };
      });
      result.stages.analytics = { enriched: enriched.length };

      // --- Preview (first rows, always returned) ---------------------------
      result.preview = enriched.slice(0, 10).map((r) => {
        const { _raw, ...rest } = r;
        return rest;
      });

      // --- Stage 9: DB ------------------------------------------------------
      if (result.dryRun || !this.store) {
        result.status = result.dryRun ? 'preview' : 'preview-no-store';
        result.insertedCount = 0;
      } else {
        const inserted = await this.store.insertRecords({
          source: result.source,
          reportType: result.reportType,
          importBatchId,
          userId: input.userId,
          workspaceId: input.workspaceId,
          sourceFileName,
          records: enriched,
          invalidRows: validation.invalid,
          duplicates: result.duplicates,
          columnMap,
        });
        result.insertedCount = inserted?.insertedCount ?? enriched.length;
        // Rows the DB already had (unique-index upsert matched an existing
        // record) — duplicates caught at the DB level, beyond in-batch dedupe.
        result.dbSkippedCount = inserted?.skippedExisting ?? 0;
        result.skippedCount += result.dbSkippedCount;
        result.status = 'completed';
      }
    } catch (err) {
      result.status = 'failed';
      result.errors.push({ code: err.code ?? 'PIPELINE_ERROR', message: err.message });
      this.logger.error?.('[importPipeline]', err);
    }

    result.finishedAt = new Date().toISOString();
    result.durationMs = Date.now() - startedAt.getTime();
    return result;
  }

  /**
   * Reprocess a previously stored import batch from its raw records
   * (stages 5-9 only — no file re-upload needed). Useful after fixing a
   * column mapping or a validator bug.
   */
  async reprocess({ importBatchId, reportType, rawRows, store = this.store }) {
    // Raw rows may be passed in directly (importService loads them from
    // RawRecord) or loaded from the store by batch id. Only require a
    // loadRawRecords() store method when no rows were supplied — the
    // previous guard threw even with rows in hand, which made every
    // reprocess fail.
    const raw = rawRows ?? (store?.loadRawRecords ? await store.loadRawRecords(importBatchId) : null);
    if (!raw || raw.length === 0) {
      throw new Error('No stored raw rows found for this import batch — re-upload the file to re-import it.');
    }
    const columnMap = buildColumnMap(reportType, Object.keys(raw[0] ?? {}));
    const mapped = raw.map((row) => mapRow(columnMap, row));
    const validation = validateRows(mapped, reportType, { required: REPORT_MAPPINGS[reportType].required });
    const deduped = await dedupeAgainstStore(validation.valid, reportType, store, new Set());
    const enriched = deduped.unique.map((row) => ({
      ...row,
      _derived: deriveAnalytics(row, reportType),
      _trace: { source: sourceForReportType(reportType), reportType, importBatchId, reprocessed: true },
    }));
    const inserted = await store.insertRecords({
      source: sourceForReportType(reportType),
      reportType,
      importBatchId: `${importBatchId}-reprocessed`,
      records: enriched,
      invalidRows: validation.invalid,
      duplicates: deduped.duplicates,
      columnMap,
    });
    // Rows the DB already had (unique-index upsert matched an existing
    // record) count as skipped too — otherwise a reprocess of an already
    // imported file would report 0 inserted AND 0 skipped, as if the
    // rows had vanished.
    const dbSkipped = inserted?.skippedExisting ?? 0;
    return {
      importBatchId,
      status: 'completed',
      validationReport: validation.summary,
      insertedCount: inserted?.insertedCount ?? enriched.length,
      skippedCount: deduped.duplicates.length + validation.invalid.length + dbSkipped,
    };
  }

  async #ingest(file, format, maxRows) {
    if (format === 'xlsx') {
      const { rows, headers, rowCount } = await parseXlsx(file, { maxRows });
      return { rows, headers, rowCount, errorCount: 0 };
    }
    if (format === 'csv') {
      const rows = [];
      const res = await parseCsvStream(file, {
        maxRows,
        onRow: (row) => rows.push(row),
        onError: () => {},
      });
      return { rows, headers: res.headers, rowCount: res.rowCount, errorCount: res.errorCount };
    }
    throw new Error(`Unsupported format "${format}". Supported: csv, xlsx.`);
  }

  #detectFormat(fileName) {
    if (typeof fileName === 'string' && /\.xlsx?$/i.test(fileName)) return 'xlsx';
    return 'csv';
  }
}

export default ImportPipeline;
