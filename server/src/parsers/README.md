# Parsers — Import pipeline (`server/src/parsers/`)

Imports are the heart of KDP Intelligence: Amazon KDP has **no universal
public API for publisher reporting**, so the product is built around
**file imports first** (CSV / XLSX exports from the KDP dashboard and the
Amazon Ads console). Nothing here ever asks for, stores, or uses an Amazon
password, and nothing scrapes KDP or bypasses a CAPTCHA / rate limit / ToS.

## Files

| File | Purpose |
|---|---|
| `csvParser.js` | Dependency-free streaming CSV parser (RFC 4180: quoted fields, embedded newlines, BOM, CRLF) + header normalization |
| `xlsxParser.js` | ExcelJS wrapper (optional dep: `npm install exceljs`); clear error when missing |
| `columnMappings.js` | Per-report-type column mappings. KDP and Ads exports do **not** share column names — every known variant is listed per canonical field |
| `validators.js` | Row validation + error collection, loose number/date/currency coercion |
| `dedupe.js` | Duplicate detection via `source + externalId + date` composite key (SHA-256) |
| `importPipeline.js` | The 9-stage pipeline: Source → Connector → Ingestion → Raw → Validation → Normalization → Deduplication → Analytics → DB |
| `index.js` | Public re-exports |

## Pipeline stages

1. **External Source** — `kdp`, `amazon-ads`, `google-trends`
2. **Connector** — the integration adapter that produced the file
3. **Ingestion** — CSV streaming parse / XLSX parse into raw rows
4. **Raw** — the raw record is preserved verbatim with the import batch
5. **Validation** — per-row, errors collected (never thrown); invalid rows stay in the job for the error report
6. **Normalization** — column mapping + coercion to canonical fields
7. **Deduplication** — `source|externalId|date` composite key; duplicates skipped, never silently overwritten
8. **Analytics** — derived metrics per row (ACOS, CTR, CPC, ROAS, royalty/unit, losing-campaign flags)
9. **DB** — persist via the injected `store`, or dry-run for preview

Every record carries `_trace = { source, reportType, importBatchId,
sourceFileName, rowNumber }` plus its raw row, so any number in the app can
be traced back to the exact source report and import batch.

## Report types (`columnMappings.js`)

`kdp-sales`, `kdp-royalty`, `kdp-kenp`, `ads-campaign`, `ads-keyword`,
`ads-search-term`, `trends`. Detection (`detectReportType`) scores headers
and only claims a type when a strong `detect` header matched — a low score
means the UI must ask the user to pick a type, never silently guess.
To add a header variant, append its **normalized** form to the field's
`variants` list.

## Store interface (persistence)

The pipeline does not import Mongoose models directly — the other agent
owns `server/src/models/`. Persistence goes through an injected `store`:

```js
const store = {
  // Return a Set of dedupe-key hashes already stored for this source.
  loadSeenHashes: async (source) => new Set(),
  // Return a Set of hashes (subset of `hashes`) already in the DB.
  existingHashes: async (hashes) => new Set(),
  // Persist one import batch. Returns { insertedCount, skippedExisting }.
  // `skippedExisting` counts rows the DB already had (unique-index upsert
  // matched an existing record) — duplicates caught at the DB level.
  insertRecords: async ({ source, reportType, importBatchId, userId,
    workspaceId, sourceFileName, records, invalidRows, duplicates,
    columnMap }) => ({ insertedCount: records.length, skippedExisting: 0 }),
  // Load raw records of a batch, for reprocessing.
  loadRawRecords: async (importBatchId) => [ /* raw rows */ ],
};
```

All methods are optional: without a store the pipeline runs fully
in-memory and returns the preview / validation report. `importService.js`
(`server/src/services/`) provides the real Mongoose store.

### Real Mongoose wiring (importService.js)

- `ImportJob` (`kind`: sales | royalties | kenp | advertising | expenses)
  is created first; its `_id` is passed as `importBatchId`, so the batch
  id **is** the job id and every record's `importJobId` traces it back.
- Normalized rows are upserted into the real record models, whose unique
  indexes are the final dedupe guard:
  - `kdp-sales` → `SalesRecord` (unique: workspace + asin + marketplace + date + type)
  - `kdp-royalty` → `RoyaltyRecord` (unique: workspace + asin + marketplace + date + status)
  - `kdp-kenp` → `KenpRecord` (unique: workspace + asin + marketplace + date)
  - `ads-campaign` / `ads-keyword` → `Campaign` (+ `AdGroup`, `KeywordTarget`)
    upserted by name, then `AdDailyMetric` (unique: workspace + campaign + date)
  - `ads-search-term` → `SearchTerm`
  - `trends` → `Trend` (full master-prompt field set: topic, description,
    country, sourceUrl, collectionDate, historicalInterest, growthRate,
    direction, seasonality, publishingRelevance, competitionIndicators,
    aiOpportunityScore + scoreExplanation; `score` mirrors
    `aiOpportunityScore`) + `TrendSnapshot`
  - Live trend fetches (`POST /trends/sync`, source `google-trends` /
    `reddit`) are stored the same way by `services/trendsService.js`
    (`storeFetchedTrend`); the latest Google Trends point is also recorded
    as a `KeywordDailyMetric` row for that term.
  - Books are upserted into `Book` by ASIN when a row carries a title/ASIN.
- In-batch duplicates are caught by the pipeline's composite-key dedupe;
  cross-batch duplicates are caught by the models' unique indexes
  (reported as `dbSkippedCount`). The pipeline never overwrites an existing
  record — an upsert that matches only fills missing fields.
- There is **no `RawRecord` model yet**: full raw-record preservation and
  `reprocess()` need one. Until the models agent adds it, invalid rows are
  stored (capped) as strings in `ImportJob.errors` and summarized in
  `ImportJob.message`; the uploaded file itself is the raw source of truth.
  Proposed `RawRecord` schema is documented in `importService.js`.
  `reprocess()` therefore throws a clear error until that model exists —
  it does not silently pretend to reprocess.

## Import preview / validation report / error report / reprocessing

- `pipeline.run({ file, fileName, dryRun: true })` returns the **preview**
  (first 10 enriched rows), `validationReport` summary,
  `errorReport.rows` (invalid rows with per-field errors + raw data),
  `duplicates`, and `columnMap` (including `unmapped` headers).
- `pipeline.run({ ..., dryRun: false })` with a store persists the batch.
- `pipeline.reprocess({ importBatchId, reportType })` re-runs stages 5–9
  from stored raw records — no file re-upload needed.

## Running the demo seed

```bash
DEMO_SEED=true node server/scripts/seed-demo.js
```

See `server/src/ai/README.md` for the demo-data rules (flagged DEMO DATA,
refuses in production, never mixed with real data).

## Limitations (honest)

- Amazon KDP has no universal public API for publisher reporting; imports
  are file-based by design. Do not add scraping, credential capture, or
  CAPTCHA bypassing — the product must never request an Amazon password.
- Amazon Ads API requires registration/approval; see
  `integrations/adsAdapter.js` — it reports `not-configured` until then.
- The built-in CSV parser reads the file into memory after streaming it
  in; for multi-GB files split the file first or use `csv-parse`.
- Ambiguous `d/m` vs `m/d` dates: the validator assumes `m/d` when the
  first part is ≤ 12 (KDP US exports); EU exports with `d/m` where day ≤ 12
  will be misread — users should prefer ISO dates or set the locale
  explicitly (future: per-workspace date-locale setting).
- `utils/importValidation.js` (owned by the utils agent) has its own
  header normalizer (`normalizeHeader` → spaces) and `REQUIRED_COLUMNS`
  per import kind. The pipeline's normalizer (`csvParser.normalizeHeader`
  → underscores) is the canonical one for the pipeline; the two agree on
  the common cases but are not identical — do not mix them in one code path.
