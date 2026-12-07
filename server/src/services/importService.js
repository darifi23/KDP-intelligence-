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
 * KNOWN GAP — keyword-level daily metrics: there is no KeywordDailyMetric
 * model, and AdDailyMetric has a unique index on (workspace, campaign,
 * date), so per-keyword-per-day metrics cannot be stored without colliding
 * with the campaign-day row. Keyword rows are therefore aggregated to
 * campaign-day grain for AdDailyMetric, and the per-keyword detail
 * (text / match type / bid) is kept on KeywordTarget. Per-keyword spend /
 * clicks / orders are NOT persisted until the models agent adds a
 * KeywordDailyMetric model. The analyst reports DATA INSUFFICIENT for
 * keyword questions until then — it does not invent keyword metrics.
 * Search-term metrics DO persist (SearchTerm has its own collection).
 *
 * Raw records: there is no RawRecord model yet, so `reprocessImport()`
 * throws a clear error instead of pretending. Invalid rows are stored
 * (capped at 50) as strings in ImportJob.errors, with counts in
 * ImportJob.message. Proposed RawRecord schema for the models agent:
 *   { workspaceId, importJobId, rowNumber, raw: Mixed, dedupeKeyHash,
 *     status: 'pending|valid|invalid|duplicate' }
 *   + index { importJobId: 1, rowNumber: 1 }, unique { dedupeKeyHash: 1 }
 *
 * Trends imports have no ImportJob kind (ImportJob.kind enum is
 * sales|royalties|kenp|advertising|expenses), so they run with a UUID
 * batch id and persist Trend/TrendSnapshot directly.
 */

import { ImportPipeline } from '../parsers/importPipeline.js';
import { REPORT_TYPES } from '../parsers/columnMappings.js';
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
  ExchangeRate,
} from '../models/index.js';
import { toDecimal128 } from '../utils/money.js';

export const REPORT_TYPE_TO_KIND = {
  'kdp-sales': 'sales',
  'kdp-royalty': 'royalties',
  'kdp-kenp': 'kenp',
  'ads-campaign': 'advertising',
  'ads-keyword': 'advertising',
  'ads-search-term': 'advertising',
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
                  ...common, type: 'sale', format: normalizeFormat(row.format),
                  units: row.unitsSold ?? 0, royalty: dec(row.royalty), grossRevenue: dec(row.listPrice != null && row.unitsSold != null ? row.listPrice * row.unitsSold : null),
                },
              },
              upsert: true,
            },
          });
        } else if (reportType === 'kdp-royalty') {
          ops.push({
            updateOne: {
              filter: { workspaceId: wsId, asin: asinKey, marketplace, date, status: 'estimated' },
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
        const key = `${campaign._id}|${row.date}`;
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
          filter: { workspaceId: wsId, campaignId: agg.campaign._id, date: agg.date },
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

    return { insertedCount: inserted, skippedExisting: skipped };
  }

  return {
    insertRecords,
    // In-batch dedupe is done by the pipeline; cross-batch dedupe is done
    // by the models' unique indexes via upserts (see insertRecords).
    // loadRawRecords is intentionally absent: no RawRecord model exists yet.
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
 * This is what routes/imports.js should call (the route currently only
 * records a queued job — wiring this in is a routes-agent change).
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
    err.preview = preview;
    throw err;
  }
  const detectedType = preview.reportType;
  if (!REPORT_TYPES.includes(detectedType)) throw new Error(`Unknown report type: ${detectedType}`);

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
    await job.save();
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
 * Reprocessing is NOT supported until a RawRecord model exists (see header).
 * This throws a clear error rather than pretending to reprocess.
 */
export async function reprocessImport() {
  throw new Error(
    'Reprocessing requires a RawRecord model (raw records are not stored yet). ' +
    'Re-upload the file to re-import it; invalid rows from the last import are listed on the ImportJob.',
  );
}

export default { createImport, previewImport, getImportJob, listImportJobs, reprocessImport, createMongooseStore, fxStore, normalizeMarketplace, normalizeFormat, REPORT_TYPE_TO_KIND };
