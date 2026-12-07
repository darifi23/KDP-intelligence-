# KDP Intelligence — Database

MongoDB + Mongoose. All models in `server/src/models/`, exported from
`server/src/models/index.js`.

## Collections (31)

| Collection | Purpose | Key fields |
| --- | --- | --- |
| users | Accounts | email (unique), passwordHash (bcrypt), name |
| workspaces | Tenant root | name, slug, plan, currency |
| memberships | User ↔ workspace | workspaceId, userId, role (owner/admin/member/viewer); unique (workspace, user) |
| integrations | Connected services | workspaceId, provider (kdp/amazon-ads/csv-import), status, lastSyncAt, lastError |
| marketplaces | Reference data | code (`amazon.com`), currency, name |
| books | Catalog | workspaceId, title, asin (unique per workspace), format, status (11-step workflow), price (Decimal128), currency |
| bookIdentifiers | Extra IDs | bookId, type (ISBN-13/ISBN-10/ASIN), value |
| salesRecords | Daily sales | workspaceId, asin, marketplace, date, format, units, grossRevenue (Decimal128); unique (workspace, asin, marketplace, date, type) |
| royaltyRecords | Royalties | workspaceId, asin, date, royalty (Decimal128), status (estimated/finalized/paid), periodStart/End |
| kenpRecords | KU reads | workspaceId, asin, date, kenpPages |
| adProfiles | Ads accounts | workspaceId, profileId, marketplace |
| campaigns | Ad campaigns | workspaceId, name, type, targetingType, status, dailyBudget (Decimal128) |
| adGroups | Ad groups | campaignId, name, status |
| keywordTargets | Targeted keywords | campaignId, text, matchType, bid (Decimal128), status |
| searchTerms | Search-term performance | campaignId, term, date, clicks, spend, sales (Decimal128) |
| adDailyMetrics | Campaign-day ads | workspaceId, campaignId, date, impressions, clicks, spend, sales (Decimal128); unique (workspace, campaign, date) |
| trends | Trend topics | workspaceId, topic, description, country, category, source, sourceUrl, collectionDate, historicalInterest, growthRate, direction, seasonality, publishingRelevance, competitionIndicators, aiOpportunityScore (0–100) + scoreExplanation |
| trendSnapshots | Trend history | trendId, date, score |
| keywords | Tracked keywords | workspaceId, text, marketplace, searchVolume, competition; unique (workspace, text, marketplace) |
| keywordDailyMetrics | Keyword daily metrics | workspaceId, keyword (lowercase), marketplace, date (UTC midnight), demandEstimate, competition, trendDirection, source, confidence; unique (workspace, keyword, marketplace, date) — re-recording the same day updates the row, never duplicates |
| niches | Niche research | workspaceId, name, opportunityScore |
| competitors | Tracked books | workspaceId, asin, marketplace, title, author, price, rating, reviewCount, bsr |
| competitorSnapshots | Competitor history | competitorId, date, price, rating, reviewCount, bsr |
| expenses | Manual expenses | workspaceId, date, category, amount (Decimal128), currency, originalAmount/originalCurrency |
| exchangeRates | FX history (append-only) | from, to, date, rate — never overwrite history |
| aiInsights | AI output | workspaceId, type, title, body, severity, status, mode (`llm` \| `deterministic`), provider, data (supportingData, confidence, …) |
| notifications | In-app alerts | workspaceId, userId, type, title, message, link, read |
| syncJobs | Automation runs | workspaceId, kind, status, retryCount, lockOwner, lockExpiresAt, error |
| importJobs | Upload history | workspaceId, kind, fileName, status, totalRows/importedRows/skippedRows/errorRows, errors (capped at 50) |
| rawRecords | Verbatim imported rows (audit/reprocess) | workspaceId, importJobId, reportType, sourceFileName, rowNumber, rawData, status; capped at 10,000 rows per import; unique (workspace, importJob, rowNumber) |
| auditLogs | Audit trail | workspaceId, userId, action, entity, entityId, details |

## Rules

- **Workspace isolation:** every workspace-owned document has `workspaceId`
  (except `users`, `workspaces`, and global reference data `marketplaces` /
  `exchangeRates`). Services always filter by it.
- **Money:** `Decimal128` everywhere; helpers in `server/src/utils/money.js`
  (`toDecimal128`, `fromDecimal128`, `round2`). Original currency and
  original amount are stored alongside the base-currency amount.
- **Duplicates:** unique compound indexes (book per workspace+ASIN,
  sales per workspace+ASIN+marketplace+date+type, keyword per
  workspace+text+marketplace, membership per workspace+user, integration per
  workspace+provider+marketplace). Imports upsert with `$setOnInsert` — an
  existing record is never overwritten; the row counts as skipped.
- **Estimated vs finalized:** `royaltyRecords.status` distinguishes them;
  finance uses finalized royalties only for net profit.
- **History:** snapshots (`trendSnapshots`, `competitorSnapshots`) and
  append-only `exchangeRates` preserve history; nothing rewrites past values
  with current rates.
- **Timestamps:** all models use Mongoose `timestamps`.

## Known gaps

- **Royalty dedupe rule** (single source of truth: `server/src/utils/royaltyTotals.js`): for a given book + marketplace + calendar month, a `RoyaltyRecord` wins and `SalesRecord.royalty` for that month is superseded; with no royalty record, sales royalty counts as an estimate. Book identity is ASIN, else bookId, else title.
- **Ads-keyword daily metrics:** `KeywordDailyMetric` holds research demand/competition, not ad performance — per-keyword ad spend/clicks/orders from imports are still aggregated to campaign-day grain in `AdDailyMetric`.
- **RawRecord cap:** imports over 10,000 rows store only the first 10,000 raw rows (noted on the ImportJob); reprocessing such a file misses tail rows.
