/**
 * Import service — wires the import pipeline to the real Mongoose models.
 *
 * This is the persistence `store` the pipeline needs (see parsers/README.md).
 * It is the ONLY place that knows how pipeline rows map onto models:
 *
 *   kdp-sales     → SalesRecord   (+ Book upsert by ASIN)
 *   kdp-royalty   → RoyaltyRecord (+ Book upsert by ASIN)
 *   kdp-kenp      → KenpRecord    (+ Book upsert by ASIN)
 *   ads-campaign  → Campaign upsert + AdDailyMetric (campaign-day grain)
 *   ads-keyword   → KeywordTarget upsert + AdDailyMetric (campaign-day grain,
 *                   keyword rows aggregated — see KNOWN GAP below)
 *   ads-search-term → SearchTerm (per-term daily metrics) + Campaign upsert
 *   trends        → Trend + TrendSnapshot (no ImportJob — see below)
 *
 * Dedupe: in-batch dupes are caught by the pipeline's composite key; the
 * models' unique indexes are the final guard (upserts with $setOnInsert —
 * an existing record is NEVER overwritten, the row is counted as skipped).
 *
 * Keyword-level daily metrics: the KeywordDailyMetric model now exists
 * (one row per keyword + marketplace + calendar day, populated by trend
 * syncs and by POST /research/keywords/:id/daily-metrics). Ads-keyword
 * import rows are still aggregated to campaign-day grain for
 * AdDailyMetric, whose unique index is on (workspace, campaign, date);
 * per-keyword ad spend/clicks/orders are NOT persisted by the import
 * pipeline — KeywordDailyMetric holds research demand/competition, not
 * ad performance. The analyst therefore reports DATA INSUFFICIENT for
 * keyword ad-performance questions until that is modelled.
 * Search-term metrics DO persist (SearchTerm has its own collection).
 *
 * Raw records: every import persists its verbatim source rows as
 * RawRecord documents (capped at 10,000 rows per import — see
 * createMongooseStore.saveRawRecords), so `reprocessImport()` can re-run
 * stages 5-9 from the stored raw data without re-uploading the file.
 * ImportJob.message notes it when the raw copy was truncated.
 *
 * Trends imports have no ImportJob kind (ImportJob.kind enum is
 * sales|royalties|kenp|advertising|expenses), so they run with a UUID
 * batch id and persist Trend/TrendSnapshot directly (no RawRecords).
 */

import { ImportPipeline } from '../parsers/importPipeline.js';
import { REPORT_TYPES } from '../parsers/columnMappings.js';
import RawRecord from '../models/RawRecord.js';
import {
  ImportJob,
  Book,
  SalesRecord,
  RoyaltyRecord,
  KenpRecord,
  Campaign,
  AdGroup,
  KeywordTarget,
  SearchTerm,
  AdDailyMetric,
  Trend,
  TrendSnapshot,
  Expense,
  ExchangeRate,
} from '../models/index.js';
import { toDecimal128 } from '../utils/money.js';

export const MAX_RAW_ROWS_PER_IMPORT = 10000;

export const REPORT_TYPE_TO_KIND = {
  'kdp-sales': 'sales',
  'kdp-royalty': 'royalties',
  'kdp-kenp': 'kenp',
  'ads-campaign': 'advertising',
  'ads-keyword': 'advertising',
  'ads-search-term': 'advertising',
  expenses: 'expenses',
  trends: null, // no ImportJob kind for trends — see header
};

/** Normalize a marketplace string from a report to the app's values. */
export function normalizeMarketplace(raw) {
  if (!raw) return 'amazon.com';
  const s = String(raw).trim().toLowerCase();
  if (s.includes('.')) return s; // already like amazon.co.uk
  const map = {
    us: 'amazon.com', usa: 'amazon.com', uk: 'amazon.co.uk', gb: 'amazon.co.uk',
    de: 'amazon.de', fr: 'amazon.fr', ca: 'amazon.ca', au: 'amazon.com.au',
    jp: 'amazon.co.jp', es: 'amazon.es', it: 'amazon.it', nl: 'amazon.nl',
    mx: 'amazon.com.mx', br: 'amazon.com.br', in: 'amazon.in',
  };
  return map[s] ?? 'amazon.com';
}

/** Normalize a book format string to the Book/SalesRecord enum. */
export function normalizeFormat(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (['ebook', 'kindle', 'e-book', 'digital'].includes(s)) return 'ebook';
  if (s === 'paperback') return 'paperback';
  if (s === 'hardcover') return 'hardcover';
  if (s === 'audiobook') return 'audiobook';
  return 'other';
}

function toDate(iso) {
  return iso ? new Date(iso) : null;
}

function dec(value) {
  return value == null ? null : toDecimal128(value);
}

/**
 * The pipeline store, bound to one workspace + import job.
 * Returned counts: { insertedCount, skippedExisting }.
 */
export function createMongooseStore({ workspaceId, importJobId }) {
  const wsId = workspaceId;

  async function upsertBook(row) {
    if (!row.asin && !row.title) return null;
    if (row.asin) {
      const book = await Book.findOneAndUpdate(
        { workspaceId: wsId, asin: String(row.asin).toUpperCase() },
        {
          $setOnInsert: {
            workspaceId: wsId,
            title: row.title ?? `Untitled (${row.asin})`,
            author: row.author ?? null,
            asin: String(row.asin).toUpperCase(),
            format: normalizeFormat(row.format),
            marketplace: normalizeMarketplace(row.marketplace),
          },
        },
        { upsert: true, new: true },
      );
      return book;
    }
    let book = await Book.findOne({ workspaceId: wsId, title: row.title });
    if (!book) {
      book = await Book.create({
        workspaceId: wsId, title: row.title, author: row.author ?? null,
        format: normalizeFormat(row.format), marketplace: normalizeMarketplace(row.marketplace),
      });
    }
    return book;
  }

  async function upsertCampaign(row) {
    const name = row.campaignName ?? 'Unnamed campaign';
    const marketplace = normalizeMarketplace(row.marketplace);
    let campaign = await Campaign.findOne({ workspaceId: wsId, name, marketplace });
    if (!campaign) {
      campaign = await Campaign.create({
        workspaceId: wsId,
        campaignId: row.campaignId ? String(row.campaignId) : undefined,
        name,
        marketplace,
        status: ['enabled', 'paused', 'archived'].includes(String(row.campaignStatus ?? '').toLowerCase())
          ? String(row.campaignStatus).toLowerCase()
          : 'enabled',
        currency: row.currency ?? 'USD',
      });
    }
    return campaign;
  }

  async function upsertAdGroup(campaign, row) {
    if (!row.adGroupName) return null;
    let group = await AdGroup.findOne({ workspaceId: wsId, campaignId: campaign._id, name: row.adGroupName });
    if (!group) {
      group = await AdGroup.create({
        workspaceId: wsId, campaignId: campaign._id,
        adGroupId: row.adGroupId ? String(row.adGroupId) : undefined,
        name: row.adGroupName, currency: row.currency ?? 'USD',
      });
    }
    return group;
  }

  /** Bulk upsert helper: returns { inserted, skipped } from a bulkWrite.
   *  With ordered:false a duplicate-key clash throws MongoBulkWriteError
   *  with partial results — 11000 errors are counted as skipped (the
   *  record already existed), anything else is re-thrown. */
  async function bulkUpsert(Model, operations) {
    if (operations.length === 0) return { inserted: 0, skipped: 0 };
    try {
      const res = await Model.bulkWrite(operations, { ordered: false });
      return { inserted: res.upsertedCount ?? 0, skipped: res.matchedCount ?? 0 };
    } catch (err) {
      const writeErrors = err.writeErrors ?? [];
      const dupErrors = writeErrors.filter((e) => e.code === 11000).length;
      const nonDup = writeErrors.filter((e) => e.code !== 11000);
      if (nonDup.length > 0) throw err; // real failure — do not swallow
      const res = err.result ?? {};
      return {
        inserted: res.upsertedCount ?? res.nUpserted ?? 0,
        skipped: (res.matchedCount ?? res.nMatched ?? 0) + dupErrors,
      };
    }
  }

  async function insertRecords({ source, reportType, importBatchId, records }) {
    let inserted = 0;
    let skipped = 0;

    if (reportType === 'kdp-sales' || reportType === 'kdp-royalty' || reportType === 'kdp-kenp') {
      const bookByAsin = new Map();
      const ops = [];
      for (const row of records) {
        const asinKey = row.asin ? String(row.asin).toUpperCase() : null;
        let bookId = null;
        if (asinKey) {
          if (!bookByAsin.has(asinKey)) bookByAsin.set(asinKey, await upsertBook(row));
          bookId = bookByAsin.get(asinKey)?._id ?? null;
        }
        const marketplace = normalizeMarketplace(row.marketplace);
        const date = toDate(row.date);
        if (!date) continue;
        const common = {
          workspaceId: wsId, bookId, asin: asinKey, marketplace, date,
          currency: row.currency ?? 'USD', source: 'csv-import', importJobId,
        };
        if (reportType === 'kdp-sales') {
          ops.push({
            updateOne: {
              filter: { workspaceId: wsId, asin: asinKey, marketplace, date, type: 'sale' },
              update: {
                $setOnInsert: {
                  // Gross revenue comes from the report's revenue column
                  // when present; only fall back to list price x units.
                  // (Pre-audit code always recomputed from list price, so
                  // a report whose revenue differed — returns, discounts —
                  // was silently mis-stated.)
                  ...common, type: 'sale', format: normalizeFormat(row.format),
                  units: row.unitsSold ?? 0, royalty: dec(row.royalty), grossRevenue: dec(row.grossRevenue ?? (row.listPrice != null && row.unitsSold != null ? row.listPrice * row.unitsSold : null)),
                },
              },
              upsert: true,
            },
          });
        } else if (reportType === 'kdp-royalty') {
          ops.push({
            updateOne: {
              // No `status` in the filter: a royalty row is one fact per
              // (book, marketplace, date); its status changes over time.
              // Matching on status let a re-import after a status change
              // create a second row and double-count the royalty.
              filter: { workspaceId: wsId, asin: asinKey, marketplace, date },
              update: {
                $setOnInsert: {
                  ...common, periodStart: date, periodEnd: date, units: row.unitsSold ?? 0,
                  royalty: dec(row.royalty), status: 'estimated',
                },
              },
              upsert: true,
            },
          });
        } else {
          ops.push({
            updateOne: {
              filter: { workspaceId: wsId, asin: asinKey, marketplace, date },
              update: {
                $setOnInsert: {
                  ...common, kenpPages: row.kenpRead ?? 0, estimatedRoyalty: dec(row.kenpRoyalty ?? null),
                },
              },
              upsert: true,
            },
          });
        }
      }
      const Model = reportType === 'kdp-sales' ? SalesRecord : reportType === 'kdp-royalty' ? RoyaltyRecord : KenpRecord;
      const r = await bulkUpsert(Model, ops);
      inserted += r.inserted;
      skipped += r.skipped;
    }

    if (reportType === 'ads-campaign' || reportType === 'ads-keyword') {
      // Aggregate to campaign-day grain (see KNOWN GAP in the header).
      const campaignByName = new Map();
      const byCampaignDay = new Map();
      const keywordOps = [];
      for (const row of records) {
        if (!campaignByName.has(row.campaignName)) {
          campaignByName.set(row.campaignName, await upsertCampaign(row));
        }
        const campaign = campaignByName.get(row.campaignName);
        if (row.adGroupName) await upsertAdGroup(campaign, row);
        if (reportType === 'ads-keyword' && row.keyword) {
          keywordOps.push({
            updateOne: {
              filter: { workspaceId: wsId, campaignId: campaign._id, text: String(row.keyword).toLowerCase(), matchType: String(row.matchType ?? 'exact').toLowerCase() },
              update: {
                $setOnInsert: {
                  workspaceId: wsId, campaignId: campaign._id, text: String(row.keyword).toLowerCase(),
                  matchType: ['exact', 'phrase', 'broad', 'auto'].includes(String(row.matchType ?? '').toLowerCase()) ? String(row.matchType).toLowerCase() : 'exact',
                  keywordId: row.keywordId ? String(row.keywordId) : undefined,
                  bid: dec(row.bid), currency: row.currency ?? 'USD',
                },
              },
              upsert: true,
            },
          });
        }
        const date = toDate(row.date);
        if (!date) continue;
        // Marketplace is part of the grain: the same campaign on two
        // marketplaces on the same day is two facts, not one. (Pre-audit
        // code keyed on campaign+date only and merged them.)
        const key = `${campaign._id}|${normalizeMarketplace(row.marketplace)}|${row.date}`;
        const agg = byCampaignDay.get(key) ?? {
          campaign, marketplace: normalizeMarketplace(row.marketplace), date,
          impressions: 0, clicks: 0, spend: 0, sales: 0, orders: 0, currency: row.currency ?? 'USD',
        };
        agg.impressions += row.impressions ?? 0;
        agg.clicks += row.clicks ?? 0;
        agg.spend += row.spend ?? 0;
        agg.sales += row.sales ?? 0;
        agg.orders += row.orders ?? 0;
        byCampaignDay.set(key, agg);
      }
      const kw = await bulkUpsert(KeywordTarget, keywordOps);
      inserted += kw.inserted;
      skipped += kw.skipped;
      const metricOps = [...byCampaignDay.values()].map((agg) => ({
        updateOne: {
          filter: { workspaceId: wsId, campaignId: agg.campaign._id, marketplace: agg.marketplace, date: agg.date },
          update: {
            $setOnInsert: {
              workspaceId: wsId, campaignId: agg.campaign._id, date: agg.date,
              marketplace: agg.marketplace, impressions: agg.impressions, clicks: agg.clicks,
              spend: dec(agg.spend), sales: dec(agg.sales), orders: agg.orders, currency: agg.currency,
            },
          },
          upsert: true,
        },
      }));
      const m = await bulkUpsert(AdDailyMetric, metricOps);
      inserted += m.inserted;
      skipped += m.skipped;
    }

    if (reportType === 'ads-search-term') {
      const campaignByName = new Map();
      const ops = [];
      for (const row of records) {
        if (!row.searchTerm) continue;
        if (!campaignByName.has(row.campaignName)) {
          campaignByName.set(row.campaignName, await upsertCampaign(row));
        }
        const campaign = campaignByName.get(row.campaignName);
        const date = toDate(row.date);
        if (!date) continue;
        ops.push({
          updateOne: {
            filter: { workspaceId: wsId, term: String(row.searchTerm).toLowerCase(), date },
            update: {
              $setOnInsert: {
                workspaceId: wsId, campaignId: campaign._id, term: String(row.searchTerm).toLowerCase(),
                date, marketplace: normalizeMarketplace(row.marketplace),
                impressions: row.impressions ?? 0, clicks: row.clicks ?? 0,
                spend: dec(row.spend), sales: dec(row.sales), orders: row.orders ?? 0,
                currency: row.currency ?? 'USD',
              },
            },
            upsert: true,
          },
        });
      }
      const r = await bulkUpsert(SearchTerm, ops);
      inserted += r.inserted;
      skipped += r.skipped;
    }

    if (reportType === 'trends') {
      for (const row of records) {
        if (!row.term) continue;
        const trend = await Trend.findOneAndUpdate(
          { workspaceId: wsId, name: row.term, marketplace: 'amazon.com' },
          { $setOnInsert: { workspaceId: wsId, name: row.term, source: 'google-trends', status: 'watching' } },
          { upsert: true, new: true },
        );
        const date = toDate(row.date);
        if (!date) continue;
        const res = await TrendSnapshot.updateOne(
          { workspaceId: wsId, trendId: trend._id, date },
          { $setOnInsert: { workspaceId: wsId, trendId: trend._id, date, score: row.interest ?? null } },
          { upsert: true },
        );
        if (res.upsertedCount > 0) inserted += 1;
        else skipped += 1;
      }
    }

    if (reportType === 'expenses') {
      // Expense rows are validated upstream (category must match the
      // Expense enum — see parsers/validators.js), so rows reaching here
      // create real Expense records. Re-importing the same file upserts on
      // (workspace, date, category, description, amount): an existing
      // expense is never duplicated, it is counted as skipped.
      const bookByKey = new Map();
      const ops = [];
      for (const row of records) {
        const date = toDate(row.date);
        if (!date) continue;
        let bookId = null;
        const bookKey = row.asin
          ? `asin:${String(row.asin).toUpperCase()}`
          : row.book ? `title:${String(row.book).toLowerCase()}` : null;
        if (bookKey) {
          if (!bookByKey.has(bookKey)) {
            const found = row.asin
              ? await upsertBook({ asin: row.asin, title: row.book })
              : await Book.findOne({ workspaceId: wsId, title: row.book });
            bookByKey.set(bookKey, found);
          }
          bookId = bookByKey.get(bookKey)?._id ?? null;
        }
        const category = String(row.category ?? '').toLowerCase();
        ops.push({
          updateOne: {
            filter: { workspaceId: wsId, date, category, description: row.description ?? null, amount: dec(row.amount) },
            update: {
              $setOnInsert: {
                workspaceId: wsId, bookId, date, category,
                description: row.description ?? null,
                amount: dec(row.amount), currency: row.currency ?? 'USD',
              },
            },
            upsert: true,
          },
        });
      }
      const r = await bulkUpsert(Expense, ops);
      inserted += r.inserted;
      skipped += r.skipped;
    }

    return { insertedCount: inserted, skippedExisting: skipped };
  }

  /**
   * Persist the verbatim parsed rows as RawRecords (pipeline stage 4), so
   * the import can be reprocessed without re-uploading the file.
   * Cap: at most MAX_RAW_ROWS_PER_IMPORT rows are stored (the first rows,
   * in file order); the rest of the import still runs — only the stored
   * raw copy is truncated, and the caller is told so it can note it on
   * the ImportJob. No-op when this store has no importJobId (trends).
   */
  async function saveRawRecords({ importBatchId, reportType, sourceFileName, rows }) {
    const total = rows?.length ?? 0;
    if (!importJobId) return { stored: 0, truncated: false, total, skipped: 'no-import-job' };
    const truncated = total > MAX_RAW_ROWS_PER_IMPORT;
    const toStore = (rows ?? []).slice(0, MAX_RAW_ROWS_PER_IMPORT);
    if (toStore.length === 0) return { stored: 0, truncated, total };
    const docs = toStore.map((row, i) => {
      const { __rowNumber, ...rawData } = row ?? {};
      return {
        workspaceId: wsId,
        importJobId,
        reportType,
        sourceFileName,
        rowNumber: typeof __rowNumber === 'number' ? __rowNumber : i + 2,
        rawData,
        status: 'pending',
      };
    });
    try {
      await RawRecord.insertMany(docs, { ordered: false });
      return { stored: docs.length, truncated, total };
    } catch (err) {
      const writeErrors = err.writeErrors ?? [];
      const dupErrors = writeErrors.filter((e) => e.code === 11000).length;
      const nonDup = writeErrors.filter((e) => e.code !== 11000);
      if (nonDup.length > 0) throw err; // real failure — do not swallow
      return { stored: docs.length - dupErrors, truncated, total };
    }
  }

  /**
   * After a pipeline run, mark the stored RawRecords with their outcome:
   * invalid rows get their validation error, duplicates are marked
   * 'duplicate', everything else 'valid'. Best-effort: a failure here
   * must not fail the import itself.
   */
  async function updateRawRecordStatuses({ invalidRows = [], duplicates = [] } = {}) {
    if (!importJobId) return;
    try {
      const ops = [];
      for (const inv of invalidRows) {
        if (inv.rowNumber == null) continue;
        const msg = (inv.errors ?? []).map((e) => `${e.field}: ${e.message}`).join('; ').slice(0, 500);
        ops.push({
          updateOne: {
            filter: { workspaceId: wsId, importJobId, rowNumber: inv.rowNumber },
            update: { $set: { status: 'invalid', error: msg || 'Invalid row' } },
          },
        });
      }
      for (const d of duplicates) {
        if (d.rowNumber == null) continue;
        ops.push({
          updateOne: {
            filter: { workspaceId: wsId, importJobId, rowNumber: d.rowNumber },
            update: { $set: { status: 'duplicate' } },
          },
        });
      }
      if (ops.length > 0) await RawRecord.bulkWrite(ops, { ordered: false });
      await RawRecord.updateMany(
        { workspaceId: wsId, importJobId, status: 'pending' },
        { $set: { status: 'valid' } },
      );
    } catch {
      // Traceability bookkeeping only — never fail the import over it.
    }
  }

  /**
   * Load stored raw rows for a batch (used by pipeline.reprocess() when
   * the caller does not pass rows in directly).
   */
  async function loadRawRecords(batchId) {
    const id = batchId ?? importJobId;
    if (!id) return [];
    const rows = await RawRecord.find({ workspaceId: wsId, importJobId: id }).sort({ rowNumber: 1 }).lean();
    return rows.map((r) => ({ ...(r.rawData ?? {}), __rowNumber: r.rowNumber }));
  }

  return {
    insertRecords,
    saveRawRecords,
    updateRawRecordStatuses,
    loadRawRecords,
    // In-batch dedupe is done by the pipeline; cross-batch dedupe is done
    // by the models' unique indexes via upserts (see insertRecords).
  };
}

/** FX store for the fx adapter — append-only, never overwrites history. */
export const fxStore = {
  async getRate({ date, base, quote }) {
    const doc = await ExchangeRate.findOne({
      fromCurrency: base, toCurrency: quote, date: new Date(`${date}T00:00:00.000Z`),
    }).lean();
    return doc ? doc.rate : null;
  },
  async saveRate({ date, base, quote, rate, source }) {
    // $setOnInsert only: if a rate already exists for this date+pair it
    // stands, even if the newly fetched value differs.
    await ExchangeRate.updateOne(
      { fromCurrency: base, toCurrency: quote, date: new Date(`${date}T00:00:00.000Z`) },
      { $setOnInsert: { fromCurrency: base, toCurrency: quote, date: new Date(`${date}T00:00:00.000Z`), rate, source: source ?? 'frankfurter' } },
      { upsert: true },
    );
  },
  async getLatestRate({ base, quote, before }) {
    const filter = { fromCurrency: base, toCurrency: quote };
    if (before) filter.date = { $lte: new Date(`${before}T00:00:00.000Z`) };
    const doc = await ExchangeRate.findOne(filter).sort({ date: -1 }).lean();
    return doc ? { date: doc.date.toISOString().slice(0, 10), rate: doc.rate } : null;
  },
};

function kindForReportType(reportType) {
  return REPORT_TYPE_TO_KIND[reportType] ?? null;
}

/**
 * Run an import end-to-end and persist it.
 * @param {object} input { file, fileName, reportType?, userId, workspaceId, dryRun? }
 * @returns {Promise<ImportResult & { importJobId }>}
 *
 * This is what routes/imports.js calls for `POST /imports/upload`
 * (and `POST /imports/:id/reprocess` calls `reprocessImport()` below).
 * `file` is a Buffer (multer memory storage), a path, a stream or CSV text.
 */
export async function createImport({ file, fileName, reportType, userId, workspaceId, dryRun = false }) {
  if (!file) throw new Error('createImport requires a file (Buffer, path, stream or CSV text).');
  if (!workspaceId) throw new Error('createImport requires a workspaceId.');
  if (!userId) throw new Error('createImport requires a userId.');

  // Preview first (no DB writes) so we know the report type / columns.
  const previewPipeline = new ImportPipeline({ store: null });
  const preview = await previewPipeline.run({ file, fileName, reportType, dryRun: true, maxRows: 0 });
  if (preview.status === 'failed') {
    const err = new Error(preview.errors[0]?.message ?? 'Import failed');
    err.code = preview.errors[0]?.code ?? 'IMPORT_FAILED';
    // A failed preview means the FILE is wrong (unknown type, missing
    // columns, unparseable) — that is a client error (400), not a server
    // crash. Pre-audit this surfaced as a 500.
    err.status = 400;
    err.preview = preview;
    throw err;
  }
  const detectedType = preview.reportType;
  if (!REPORT_TYPES.includes(detectedType)) {
    const err = new Error(`Unknown report type: ${detectedType}`);
    err.status = 400;
    throw err;
  }

  if (dryRun) return { ...preview, importJobId: null };

  const kind = kindForReportType(detectedType);
  let job = null;
  let importBatchId = null;
  if (kind) {
    job = await ImportJob.create({
      workspaceId, userId, kind,
      fileName: fileName ?? preview.sourceFileName,
      fileSize: Buffer.isBuffer(file) ? file.length : undefined,
      status: 'processing',
      message: `Importing ${detectedType} report…`,
    });
    importBatchId = String(job._id);
  }

  const store = createMongooseStore({ workspaceId, importJobId: job?._id ?? null });
  const pipeline = new ImportPipeline({ store });
  const result = await pipeline.run({
    file, fileName, reportType: detectedType, importBatchId,
    userId, workspaceId, dryRun: false,
  });

  if (job) {
    const errorStrings = (result.errorReport?.rows ?? []).slice(0, 50).flatMap((r) =>
      r.errors.map((e) => `Row ${r.rowNumber ?? '?'}: ${e.field} — ${e.message}`),
    );
    job.status = result.status === 'completed'
      ? (result.validationReport.invalid > 0 || result.duplicates.length > 0 ? 'partial' : 'completed')
      : 'failed';
    job.totalRows = result.validationReport?.total ?? 0;
    job.importedRows = result.insertedCount ?? 0;
    job.skippedRows = result.skippedCount ?? 0;
    job.errorRows = result.validationReport?.invalid ?? 0;
    job.errors = errorStrings;
    job.message = result.status === 'completed'
      ? `Imported ${result.insertedCount} rows (${result.skippedCount} skipped: ${result.validationReport?.invalid ?? 0} invalid, ${result.duplicates.length} in-file duplicates, ${result.dbSkippedCount ?? 0} already in DB).`
      : `Import failed: ${result.errors[0]?.message ?? 'unknown error'}`;
    if (result.rawRecordsTruncated) {
      job.message += ` Raw rows stored for reprocessing were truncated at ${MAX_RAW_ROWS_PER_IMPORT} of ${result.rawRecordsTotal ?? 0} rows.`;
    }
    await job.save();
    // Mark the stored RawRecords with their outcome (invalid / duplicate /
    // valid) so the raw copy reflects what the import actually did.
    await store.updateRawRecordStatuses({
      invalidRows: result.errorReport?.rows ?? [],
      duplicates: result.duplicates ?? [],
    });
  }

  return { ...result, importJobId: job ? String(job._id) : null };
}

/** Preview only — no ImportJob, no writes. */
export async function previewImport({ file, fileName, reportType }) {
  const pipeline = new ImportPipeline({ store: null });
  return pipeline.run({ file, fileName, reportType, dryRun: true, maxRows: 100 });
}

export async function getImportJob(id, workspaceId) {
  return ImportJob.findOne({ _id: id, workspaceId }).lean();
}

export async function listImportJobs(workspaceId, { status, kind, limit = 20 } = {}) {
  const filter = { workspaceId };
  if (status) filter.status = status;
  if (kind) filter.kind = kind;
  return ImportJob.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
}

/**
 * Reprocess a previously stored import from its RawRecords (pipeline
 * stages 5-9 only — no file re-upload needed). Useful after fixing a
 * column mapping or a validator bug: the stored verbatim rows are
 * re-normalized, re-validated and re-deduped, and the DB upserts insert
 * only rows that are not already there (an existing record is never
 * overwritten). Returns inserted/skipped counts honestly.
 * @param {string|ObjectId} importJobId
 * @param {string|ObjectId} [workspaceId] scopes the lookup when given
 */
export async function reprocessImport(importJobId, workspaceId) {
  if (!importJobId) throw new Error('reprocessImport requires an importJobId.');
  const filter = { importJobId };
  if (workspaceId) filter.workspaceId = workspaceId;
  const rawRecords = await RawRecord.find(filter).sort({ rowNumber: 1 }).lean();
  if (rawRecords.length === 0) {
    throw new Error(
      'No stored raw records found for this import job — re-upload the file to re-import it. ' +
      '(Raw rows are stored for every import; this job predates raw storage, was a trends import, or its raw copy was truncated away.)',
    );
  }
  const reportType = rawRecords[0].reportType;
  if (!REPORT_TYPES.includes(reportType) && reportType !== 'expenses') {
    throw new Error(`Stored raw records have unknown report type "${reportType}" — cannot reprocess.`);
  }
  const job = await ImportJob.findOne({ _id: importJobId, ...(workspaceId ? { workspaceId } : {}) });
  const wsId = workspaceId ?? job?.workspaceId ?? rawRecords[0].workspaceId;
  const store = createMongooseStore({ workspaceId: wsId, importJobId });
  const pipeline = new ImportPipeline({ store });
  const rawRows = rawRecords.map((r) => ({ ...(r.rawData ?? {}), __rowNumber: r.rowNumber }));
  const result = await pipeline.reprocess({
    importBatchId: String(importJobId),
    reportType,
    rawRows,
    store,
  });
  const summary = {
    importJobId: String(importJobId),
    reportType,
    rawRows: rawRecords.length,
    insertedCount: result.insertedCount ?? 0,
    skippedCount: result.skippedCount ?? 0,
    invalidRows: result.validationReport?.invalid ?? 0,
    status: 'completed',
    message: `Reprocessed ${rawRecords.length} stored raw rows (${reportType}): ${result.insertedCount ?? 0} inserted, ${result.skippedCount ?? 0} skipped (${result.validationReport?.invalid ?? 0} invalid, rest duplicates / already in DB).`,
  };
  if (job) {
    job.status = summary.invalidRows > 0 || summary.skippedCount > 0 ? 'partial' : 'completed';
    job.importedRows = summary.insertedCount;
    job.skippedRows = summary.skippedCount;
    job.errorRows = summary.invalidRows;
    job.message = summary.message;
    await job.save();
  }
  return summary;
}

export default { createImport, previewImport, getImportJob, listImportJobs, reprocessImport, createMongooseStore, fxStore, normalizeMarketplace, normalizeFormat, REPORT_TYPE_TO_KIND };
