# KDP Intelligence — Full QA Audit Report

**Date:** 2026-12-07 / 2026-12-08 (audit run 23:46–00:15 UTC)
**Auditor role:** Senior QA Engineer / Full-Stack Software Auditor
**Scope:** entire application in `~/workspace/kdp-intelligence/` (repo `darifi23/KDP-intelligence-`,
GitHub `main` head at audit start: `2e06664b541463dcb229beaaf5e8ceb9d2f423fd`)
**Live system at audit start:** frontend `https://kdp-intelligence-frontend.vercel.app/`,
backend `https://kdp-intelligence-backend.vercel.app/` (`/health` 200,
`{"success":true,"status":"ok","service":"kdp-intelligence-server"}` — verified 2026-12-07 17:36 UTC).
**Method:** code review of every route/page/service, plus a new end-to-end test suite
(`server/tests/audit.test.js`, 16 tests) that drives the real Express app against
`mongodb-memory-server` with realistic sample reports created for the audit (KDP royalty,
sales, KENP, expense CSVs and an XLSX sales report built with ExcelJS). No mock data was
used to make tests pass; where a test expectation was wrong, the test was corrected and
the reason recorded (see §3). Nothing was pushed to GitHub, nothing was deployed, no
real `.env` was created, no secrets are in this report.

## Executive summary

- **Critical issues found: 1** — garbage file import crashed with HTTP 500. Fixed.
- **High issues found: 7** — sales gross revenue ignored; royalty duplicate after status
  change; Ads metrics collapsed across marketplaces (two causes); currency filter
  display-only; dashboard ACOS/ROAS computed from royalties instead of attributed ad
  sales; phantom "Orders" KPI/chart with no data source; Net Profit defined three
  different ways across surfaces. **All 7 fixed.**
- **Medium issues found: 2** — notifications bell was a static placeholder; Imports page
  had no expense-report option although the backend supports it. **Both fixed.**
- **Low issues found: 3** — auth cookie name hardcoded; `GET /api/v1` returned 404;
  Topbar profile fallback showed a hardcoded personal name. **All 3 fixed.**
- **Verification after fixes:** `cd server && npm test` — **85/85 pass, 9 test files**
  (was 69/69 before the audit; +16 new audit tests). `cd server && node scripts/e2e-smoke.mjs`
  — **9/9 pass**. `cd client && npm run build` — **succeeds**, entry JS 34.79 kB.
- **Remaining known limitations (medium/low, left open with reasons):** see §6.

## 1. Findings — fixed

### 1.1 Critical — Garbage file import returned HTTP 500
- **Feature:** CSV/XLSX import error handling.
- **Problem:** `createImport` rethrew preview failures (unknown report type, missing
  columns) without a status, so the error handler defaulted to HTTP 500. A user uploading
  a wrong file saw a server crash instead of a validation message.
- **Fix:** `server/src/services/importService.js` — preview failures and unknown report
  types now set `err.status = 400`.
- **Test:** audit test "rejects a garbage file with a validation error, not a crash"
  — passes (400 with a validation report).

### 1.2 High — Sales gross revenue ignored the report's revenue column
- **Feature:** Sales import / revenue KPI.
- **Problem:** the `kdp-sales` column mapping had no `grossRevenue` field and the import
  service always recomputed gross revenue as `listPrice × units`. A realistic report
  where revenue differed (returns/discounts) was mis-stated: test report expected
  revenue 139.84, the app returned 154.83.
- **Fix:** added `grossRevenue` variants (`gross_revenue`, `revenue`, `total_revenue`,
  `gross_sales`, `net_revenue`, `sales_revenue`) to `server/src/parsers/columnMappings.js`;
  `importService` now uses `row.grossRevenue` when present, falling back to
  `listPrice × units`.
- **Test:** audit sales import test — passes (revenue 139.84, units 17).

### 1.3 High — Royalty duplicate after status change (double-counted royalties)
- **Feature:** Royalty import / duplicate detection.
- **Problem:** the `RoyaltyRecord` unique index included `status`, and the import upsert
  filter matched on `status: 'estimated'`. Re-importing the same royalty report after
  its status was marked `finalized` created a second row and double-counted the royalty
  (dashboard showed 47.06 instead of 19.88 in the failing run).
- **Fix:** unique index is now `(workspaceId, asin, marketplace, date)` without status
  (`server/src/models/RoyaltyRecord.js`); the upsert filter no longer matches on status.
- **Production action required:** in MongoDB Atlas, drop the old unique index on
  `(workspaceId, asin, marketplace, date, status)` so the new index takes effect. The
  import upsert change makes re-imports safe even before the old index is dropped.
- **Test:** audit test "does not create a second royalty row when re-importing after
  status change" — passes (still 1 `RoyaltyRecord`, re-import inserts 0).

### 1.4 High — Ads metrics collapsed across marketplaces (two causes)
- **Feature:** Amazon Ads import / campaign metrics.
- **Problem:** (a) the `AdDailyMetric` unique index was `(workspaceId, campaignId, date)`
  with no marketplace, the import aggregation key was campaign+date only, and the
  upsert filter had no marketplace — the same campaign on two marketplaces on the same
  day merged into one row. (b) Root cause found by debugging: the ads-campaign/keyword/
  search-term column mappings had **no `marketplace` field at all**, so the marketplace
  column was dropped during mapping and the dedupe key collapsed (pipeline reported
  "1 in-file duplicates" for two genuinely different rows).
- **Fix:** unique index now `(workspaceId, campaignId, marketplace, date)`
  (`server/src/models/AdDailyMetric.js`); aggregation key and upsert filter include the
  normalized marketplace; added a `marketplace` field (variants `marketplace`,
  `market_place`, `country`, `store`) to the ads-campaign, ads-keyword and
  ads-search-term mappings (`columnMappings.js` now has 7 `marketplace:` field entries).
- **Production action required:** in MongoDB Atlas, drop the old unique index on
  `(workspaceId, campaignId, date)` so the new index takes effect.
- **Test:** audit test "keeps Ads metrics separate per marketplace" — passes
  (2 `AdDailyMetric` rows; spend 35, sales 82, ACOS 42.68, ROAS 2.34).

### 1.5 High — Currency filter was display-only
- **Feature:** Dashboard/finance/sales currency handling.
- **Problem:** the client sends `?currency=` on every analytics query and formats totals
  with the selected currency, but no server service read `query.currency` — totals summed
  raw amounts across currencies and were labelled with the selected currency symbol.
- **Fix:** new shared helper `server/src/utils/currency.js` (`collectCurrencies`,
  `loadRateMap` using stored `ExchangeRate` rows only — latest rate on or before each
  row's date, `convertOne`, `sumConverted`, `currencyMeta`) wired into dashboard
  overview, finance overview and sales summary. Responses now carry `currencies`,
  `mixedCurrency`, and `conversion { to, applied, unconverted }`. When `?currency=` is
  given, money is converted from stored rates at read time (history is never rewritten);
  rows with no stored rate are reported in `conversion.unconverted` and excluded from
  the converted total, never silently included. The Dashboard now shows an amber warning
  banner naming unconverted amounts, and a note when conversion was applied.
- **Test:** audit mixed-currency test — passes (GBP 10.00 × stored rate 1.25 = 12.50 USD;
  `totalRoyalties` 39.68, `currencies` contains USD and GBP, `mixedCurrency` true,
  `conversion.to` USD, `conversion.applied` true).

### 1.6 High — Dashboard ACOS/ROAS computed from royalties, not attributed ad sales
- **Feature:** Dashboard KPIs (Advertising).
- **Problem:** `client/src/pages/Dashboard.jsx` computed `acos = adSpend / totalRoyalties`
  and `roas = royaltiesTotal / adSpend`, while the backend overview already returns
  correct `advertising.acos` / `advertising.roas` from `AdDailyMetric` attributed sales.
  Royalties are not ad-attributed sales, so the displayed ACOS/ROAS were wrong by
  definition and also disagreed with the Advertising page.
- **Fix:** Dashboard now uses `s.advertising.acos` / `s.advertising.roas` (with `—` when
  the backend reports null, e.g. zero attributed sales).
- **Test:** audit dashboard test asserts advertising ACOS 42.68 / ROAS 2.34 from attributed
  sales — passes; e2e smoke also asserts ad metrics ACOS 42.86 / ROAS 2.33 — passes.

### 1.7 High — "Orders" KPI and chart series had no data source
- **Feature:** Dashboard / Sales KPIs.
- **Problem:** `salesSummary` returned `orders: null`, the performance series has no
  orders field, and `SalesRecord` has no orders concept (units only). The Dashboard
  showed an "Orders" KPI equal to units and a Daily Sales chart "Orders" bar that
  rendered nothing; the Sales page showed an "Orders" stat from `sum.orders` (always null).
- **Fix:** removed the "Orders" KPI from the Dashboard and the "Orders" bar from the
  Daily Sales chart; the Sales page now shows a "Records" stat (`sum.recordCount`);
  `salesSummary` no longer returns `orders: null`.
- **Test:** audit tests assert real units/revenue figures instead of the phantom metric
  — pass.

### 1.8 High — Net Profit defined three different ways across surfaces
- **Feature:** Finance P&L / Dashboard P&L / Net Profit KPI.
- **Problem:** `financeService.monthlyPnl` computed net profit from **total** royalties
  (including estimates) minus ad spend and other expenses, while `financeOverview` and
  the dashboard overview used **finalized** royalties only; the dashboard performance
  series computed net profit as total royalty − ad spend, ignoring other expenses.
  `financeOverview` also filtered `status === 'finalized'` only, silently excluding
  `paid` royalties from Net Profit. Failing runs showed P&L net profit 9.07 vs the
  correct −73.11.
- **Fix:** `monthlyPnl` now returns `finalizedRoyalties` per month and
  `netProfit = finalized − adSpend − otherExpenses`; the performance series now includes
  `otherExpenses` per day and the same finalized-based net profit; `financeOverview`
  finalized royalties now use `computeRoyaltyTotals.finalizedTotal` (counts `paid` as
  well as `finalized`). The canonical rule is now everywhere:
  **Net Profit = Finalized Royalties − Advertising Expenses − Other Expenses**.
  The Dashboard and Finance P&L charts now state this definition in their descriptions,
  and the Finance P&L chart shows a separate "Finalized" bar.
- **Test:** audit tests "monthly P&L net profit uses finalized royalties only" (−73.11)
  and "performance series net profit includes other expenses" (series net profit equals
  overview net profit) — both pass.

### 1.9 Medium — Notifications bell was a static placeholder
- **Feature:** Topbar notifications.
- **Problem:** the Topbar showed hardcoded "No new notifications" and never fetched
  anything, although the `Notification` model and the daily-digest job already create
  real notifications, and there was no `/notifications` API route.
- **Fix:** new `server/src/routes/notifications.js` (`GET /` newest first with unread
  count in `meta`, `GET ?unread=true`, `POST /:id/read`, `POST /read-all`, all
  workspace-scoped) mounted at `/api/v1/notifications` in `app.js`; new
  `client/src/services/notifications.js`; the Topbar now fetches the list (React Query),
  shows an unread-count badge, lists real notifications with dates, and has a
  "Mark all read" action.
- **Test:** audit test "serves real notifications from the API" — passes (unread 1 after
  seeding one notification, 0 after mark-all-read).

### 1.10 Medium — Imports page had no expense-report option
- **Feature:** Imports.
- **Problem:** the backend supports `expenses` imports and the audit proved the expense
  CSV pipeline works, but the Imports page selector only offered royalty/sales/ads/KENP
  — the expense import was unreachable from the UI.
- **Fix:** added "Expense Report (CSV)" to `REPORT_TYPES` in
  `client/src/pages/Imports.jsx` (the service already mapped `expenses` to the right
  backend kind).
- **Test:** expense import is covered by the audit royalty+KENP+expense test — passes.

### 1.11 Low — Auth cookie name hardcoded in one place
- **Feature:** Authentication (JWT cookie).
- **Problem:** `routes/auth.js` used the literal `'kdp_token'` while the middleware reads
  `env.JWT_COOKIE_NAME`, so a custom cookie name would break login.
- **Fix:** `middleware/auth.js` now exports `cookieName()`; `routes/auth.js` uses it for
  set/clear cookie.

### 1.12 Low — `GET /api/v1` did not exist
- **Feature:** API root / discoverability.
- **Problem:** `app.js` root `/` response pointed at `/api/v1` as "docs", but no such
  route existed (404).
- **Fix:** `app.js` now has `GET /api/v1` returning a route index listing the real
  endpoints.

### 1.13 Low — Topbar profile fallback showed a hardcoded personal name
- **Feature:** Topbar profile menu.
- **Problem:** when `user` was null the profile button showed "Waha" — a hardcoded
  personal name in the product UI.
- **Fix:** fallback is now "Account".

## 2. Checks performed — per feature (all 15 requested checks)

| # | Check | Status after fixes | Evidence |
|---|-------|--------------------|----------|
| 1 | Every navigation link and route (10 modules + imports/auth/settings) | ✅ Pass | Route cross-check: every client `api.get/post/put/patch/delete` path has a matching server route (dashboard overview/summary/performance/top-books, sales, sales/summary, sales/by-book, advertising campaigns/keywords/metrics/search-terms, ai insights/recommendations/analyze/ask, auth register/login/logout/me/forgot-password/reset-password, automation status/integrations/connect/disconnect/sync-jobs/import-history/sync, books CRUD + performance, finance overview/pnl/expenses, imports history/upload/get/delete/reprocess, research keywords/competitors/compare/analyze, trends list/get/categories, notifications list/read/read-all). No dead buttons found by grep for empty `onClick` handlers; disabled states are pending-state guards only. |
| 2 | All dashboard filters (date/marketplace/currency/global) | ✅ Pass after fix | `FiltersContext` presets, `filterParams` sends startDate/endDate/marketplace/currency on every analytics query; currency now actually converts server-side (§1.5). Marketplace filter is honoured by the queries; global search navigates to `/books?search=`. |
| 3 | Every chart uses real database queries | ✅ Pass | All charts are fed by `useQuery` calls to the API (Dashboard 5 queries, Finance 5, Advertising 5, Sales 3, Trends 2, Research 2, Keywords 3, Competitors 3, Books 3, BookDetail 4, AiAnalyst 2, Automation 6). No hardcoded chart data arrays found in pages; the only static arrays are the Integrations name/description list and the Imports report-type selector. |
| 4 | KPI calculations (CTR/CPC/ACOS/ROAS/conversion/break-even ACOS, zero denominators, Net Profit, estimated vs finalized, Ads sales never added to royalties) | ✅ Pass after fixes | `server/src/utils/analytics.js` pure functions return `null` on zero denominators via `safeDiv`; `aggregateAdMetrics` verified by tests. Estimated vs finalized separation enforced by `royaltyTotals.js` (royalty report supersedes sales-report royalties for the same book/marketplace/month). Ads attributed sales are never added to royalties (audit dashboard test asserts royalties 27.18 while advertising sales are 82). Net Profit canonical rule now consistent everywhere (§1.8). ACOS/ROAS now from attributed sales (§1.6). |
| 5 | CSV and XLSX imports with realistic sample reports | ✅ Pass after fixes | Audit suite imports a KDP sales CSV (3 rows, gross revenue differing from listPrice × units), royalty CSV, KENP CSV (1250 + 800 pages), expense CSV, and an XLSX sales report built with ExcelJS — all end-to-end through the real pipeline against mongodb-memory-server. |
| 6 | Duplicate detection on re-import | ✅ Pass after fixes | Sales re-import inserts 0; royalty re-import after status change inserts 0 (§1.3); Ads re-import covered by e2e smoke ("duplicate import skipped", 1 already in DB). In-file duplicates are reported in the import summary. |
| 7 | Financial calculations and currency handling (Decimal128, original currencies, no silent FX overwriting, FX fallback) | ✅ Pass after fix | Money stored as Decimal128; original currencies preserved on records; FX conversion happens only at read time from stored `ExchangeRate` rows (never rewrites history); unconverted amounts are reported, not silently included (§1.5). FX adapter: Frankfurter hosts `api.frankfurter.dev/v1` then `api.frankfurter.app`, ECB daily XML fallback, append-only stored rates, sync throws if 0 fresh rates stored (existing `fxAdapter` tests 6/6). |
| 8 | Amazon Ads metrics and attribution logic | ✅ Pass after fixes | Multi-marketplace separation fixed (§1.4); ACOS/ROAS from attributed sales (§1.6); aggregate metrics verified in audit + e2e smoke. |
| 9 | Authentication and workspace data isolation | ✅ Pass | Register creates User (bcrypt, 12 rounds) + Workspace + owner Membership; login checks bcrypt and active status; JWT in HTTP-only cookie (`cookieName()` now shared, §1.11); password reset uses a crypto-random token stored only as SHA-256 hash with 1 h expiry, single-use, always returns the same generic message. Workspace isolation proven by test: user B's overview shows units 0 / `hasData` false and GET on user A's book returns 404. Wrong password / invalid token return 401 JSON (`INVALID_TOKEN`). |
| 10 | Loading, empty, success, error states on every page | ✅ Pass | Every data page uses `TableSkeleton`/`ChartCard` loading states, `EmptyState` components, and `ErrorBanner` on query error (verified by reading all 16 pages). Imports upload shows success/error status messages; the garbage-file case now returns a proper 400 validation report instead of a crash (§1.1). |
| 11 | Responsive layouts (mobile/tablet/desktop) | ✅ Pass | Viewport meta in `client/index.html`; mobile sidebar slide-in with overlay, hamburger `lg:hidden`; mobile filter bar `lg:hidden`; dashboard grids `grid-cols-2` mobile → `md:grid-cols-3` → `xl:grid-cols-5`; charts stack at `lg:grid-cols-2`. The register page was already confirmed to fit a phone screen (user screenshot 2026-12-07). No rendered-output check was possible in this VM (no browser here); breakpoints were verified in code. |
| 12 | API error handling (invalid input, missing auth, DB unavailable) | ✅ Pass | `errorHandler` maps ValidationError → 400, CastError → 400 `INVALID_ID`, duplicate key 11000 → 409, ZodError → 400, otherwise status or 500 with a generic message (never a stack trace or HTML). DB-unavailable path returns 503 `DB_UNAVAILABLE` (verified live on Vercel 2026-12-07 before Atlas access was opened). Garbage import now 400 (§1.1). Unauthenticated requests return 401 JSON. |
| 13 | Hardcoded demo values / sample data leaking into the real app | ✅ Pass | Grep found no hardcoded KPI/chart data in pages. The demo seed (`server/scripts/seed-demo.js`) is not reachable from any route or UI (no references outside the script itself) and is clearly flagged as demo-only; it is never mixed with real data. |
| 14 | External integrations report their real connection status | ✅ Pass | `getAllStatuses` reports honest statuses: Amazon Ads connect from the UI is refused with `INTEGRATION_REQUIRES_ENV` unless the provider is kdp/csv-import; the scheduler logs an honest failure when Ads credentials are absent ("Amazon Ads API is not configured…") and the e2e smoke asserts that failure message. Google Trends is env-gated/experimental. FX adapter `getStatus` reports the feed with a message. AI provider is env-gated with a deterministic fallback; insights record `llm` vs `deterministic` mode. Nothing claims "connected" when it is not. |
| 15 | All forms, buttons, filters, export functions actually work | ✅ Pass after fix | All buttons wire to mutations/queries; sales CSV/XLSX export uses `api.download` (exists and returns a Blob, downloaded via `downloadBlob`). The one gap found — expense import had no UI entry — is fixed (§1.10). Settings "Save preferences" only shows a toast (theme/currency/marketplace are applied immediately via context and theme persists in localStorage; preferences are not persisted to the server/workspace) — see §6. |

## 3. Test results (real output)

### 3.1 New audit suite — `server/tests/audit.test.js` (16 tests)
Realistic end-to-end tests via HTTP against the real Express app + mongodb-memory-server.
Sample data used: sales CSV rows — 2026-11-05 B0AAA111111 Cozy Mystery Coloring Book
amazon.com 10 units royalty 14.20 gross revenue 84.91 paperback 9.99 USD; 2026-11-06 same
ASIN 4 units 5.68 / 39.96; 2026-11-06 B0BBB222222 Zen Puzzle Book 3 units 4.20 / 14.97
ebook 4.99 USD (expected revenue 139.84, units 17); royalty 2026-11-01 B0AAA111111
14 units 19.88 USD; KENP 2026-11-05 1250 pages, 2026-11-06 800 pages; expenses cover
45.00 USD 2026-11-05, tools 12.99 USD 2026-11-06; Ads same campaign/day on two
marketplaces (amazon.com 1000 impressions / 50 clicks / spend 25.00 / sales 60.00 / 6
orders USD; amazon.co.uk 500 / 20 / 10.00 / 22.00 / 2 orders GBP); XLSX sales row
2026-11-07 B0CCC333333 Space Puzzle Book 2 units 3.10 / 9.98 paperback 4.99 USD.

- **First run (2026-12-07 23:49 UTC): 5 passed, 10 failed.** Failures exposed the
  findings in §1.1–§1.5 and §1.8 (sales revenue 154.83 vs 139.84; royalty re-import
  inserted 1 vs 0; Ads inserted 1 vs 2; garbage file 500; dashboard totalRoyalties
  47.06 vs 19.88 from the duplicate royalty row; P&L net profit 9.07 vs −73.11;
  mixed currencies 400 `Invalid id: Invalid Date`).
- **Second run after the first batch of fixes (2026-12-07 23:52 UTC): 9 passed, 6 failed.**
- **Final run (2026-12-08 00:01 UTC, after all fixes): 16 passed, 0 failed.**
- Two test expectations were corrected during the audit because the **app was right and
  the test data arithmetic was wrong**: (1) the expense CSV originally used category
  `"cover-design"`, which the app correctly rejected — the Expense enum is
  `['ads','cover','editing','formatting','tools','tax','other']`; changed to `"cover"`.
  (2) Dashboard/finance `totalRoyalties` expectations were corrected from 19.88 to
  24.08 (B0BBB222222's 4.20 has no royalty report, so it legitimately counts as an
  estimate: 19.88 + 4.20), and the mixed-currency total from 35.48 to 39.68
  (19.88 + 12.50 + 3.10 + 4.20).

### 3.2 Full server test suite — `cd server && npm test`
```
Test Files  9 passed (9)
     Tests  85 passed (85)
```
Was 69/69 before the audit; +16 new audit tests (audit 16, analytics 11, api-smoke 4,
db 14, fxAdapter 6, importValidation 4, reprocess 2, trends 21, vercel-entry 7).

### 3.3 E2E smoke — `cd server && node scripts/e2e-smoke.mjs`
```
PASS register
PASS import sales Imported 3 rows (0 skipped: 0 invalid, 0 in-file duplicates, 0 already in DB).
PASS import advertising Imported 2 rows (0 skipped: 0 invalid, 0 in-file duplicates, 0 already in DB).
PASS dashboard overview {"impressions":1800,"clicks":90,"spend":45,"sales":105,"orders":10,"ctr":5,"cpc":0.5,"acos":42.86,"roas":2.33,"conversionRate":11.11}
PASS ad metrics ACOS/ROAS {...}
PASS AI analyze recommendations=2
PASS Ads sync fails honestly without credentials Sync failed: Amazon Ads API is not configured. ...
PASS import sales Imported 0 rows (1 skipped: 0 invalid, 0 in-file duplicates, 1 already in DB).
PASS duplicate import skipped
```
**9/9 pass.** (Note: the smoke script's dashboard overview still prints an `orders`
field from the advertising aggregate — that is the real Ads orders count from
`AdDailyMetric`, not the phantom dashboard Orders KPI that was removed.)

### 3.4 Client build — `cd client && npm run build`
```
✓ built in 6.56s
dist/assets/Dashboard-*.js  11.51 kB
dist/assets/index-*.js      34.79 kB   (was 32.72 kB before the audit)
```
Build succeeds; entry JS grew slightly from the currency banner and notifications wiring.

### 3.5 Debugging notes (honest record)
- During the audit a duplicate-import syntax error was found in
  `server/src/services/financeService.js` (the overview edit had duplicated the import
  block — `Expense` and `ApiError` declared twice). It was found via plain `node --check`
  and fixed by removing the duplicate lines. **Unexplained observation:** the earlier
  vitest run had still passed 9 tests while that file contained the duplicate-import
  syntax error. This is recorded here as observed; do not rely on it. All files were
  re-verified with `node --check` after the fix.
- A `loadRateMap` date bug was found by debugging: dates arrived as `Date` objects and
  string interpolation produced a non-ISO string, causing `Invalid Date` and a Mongoose
  CastError → 400 on mixed-currency overview. Fixed by normalizing dates to
  `yyyy-mm-dd` strings in `server/src/utils/currency.js`.
- The Ads marketplace collapse was found by a debug script (written to
  `/tmp/kdp-debug.mjs`, copied into the server tree only to run it, removed after each
  run). It showed the pipeline reporting "1 in-file duplicates" for two genuinely
  different rows, which led to the missing `marketplace` field in the Ads column mappings.

## 4. Files changed in this audit (not pushed, not deployed)

- **New:** `server/tests/audit.test.js` (16 tests); `server/src/utils/currency.js`;
  `server/src/routes/notifications.js`; `client/src/services/notifications.js`.
- **Modified (server):** `server/src/parsers/columnMappings.js` (grossRevenue for
  kdp-sales; marketplace for ads-campaign/keyword/search-term);
  `server/src/services/importService.js` (grossRevenue use, royalty upsert filter without
  status, Ads aggregation key and upsert filter include marketplace, preview failures
  now status 400); `server/src/models/RoyaltyRecord.js` (unique index without status);
  `server/src/models/AdDailyMetric.js` (unique index with marketplace);
  `server/src/services/dashboardService.js` (currency conversion + metadata, performance
  series with otherExpenses and finalized-based net profit);
  `server/src/services/financeService.js` (finalizedTotal fix, monthlyPnl finalized per
  month + finalized-based net profit, currency conversion + metadata, duplicate-import
  syntax error fixed); `server/src/services/salesService.js` (currency conversion +
  metadata, removed `orders: null`); `server/src/middleware/auth.js` (`cookieName()`
  export); `server/src/routes/auth.js` (uses `cookieName()`); `server/src/app.js`
  (`GET /api/v1` route index, notifications route mounted).
- **Modified (client):** `client/src/pages/Dashboard.jsx` (ACOS/ROAS from attributed
  sales, Orders KPI and Orders chart bar removed, mixed-currency banner/note, P&L
  description states the net-profit definition); `client/src/pages/Sales.jsx` (Orders
  stat → Records); `client/src/pages/Finance.jsx` (P&L chart gains a "Finalized" bar,
  description states the net-profit definition); `client/src/pages/Imports.jsx`
  (expense report type added); `client/src/components/Topbar.jsx` (real notifications
  fetch with unread badge and mark-all-read, profile fallback "Account" instead of a
  hardcoded name).
- Tree left clean and push-ready: `server/node_modules`, `client/node_modules` and
  `client/dist` removed; no `.env` created; no secrets in code or in this report.

## 5. Production follow-up (manual, for the owner — not done by the auditor)

1. **Atlas — drop two old unique indexes** (see §1.3, §1.4):
   - `RoyaltyRecord`: drop the unique index on `(workspaceId, asin, marketplace, date, status)`.
   - `AdDailyMetric`: drop the unique index on `(workspaceId, campaignId, date)`.
   The new indexes are created by the app on next connect; the import upsert changes
   make re-imports safe even before the old indexes are dropped.
2. Push the audit changes to GitHub `main` (the auditor did not push); Vercel will
   auto-deploy frontend and backend from `main`.
3. After deploy, re-import one royalty report and one Ads report to confirm no
   duplicates are created in production, and open the Dashboard with a multi-currency
   workspace to confirm the currency banner behaves.

## 6. Remaining medium/low issues left unfixed, with reasons

1. **Expense re-import dedupe has no unique index on `Expense`.** (Medium, pre-existing.)
   Re-importing the same expense CSV can create duplicate expense rows; the import
   service has no dedupe key for expenses. Fixing it requires choosing a dedupe key
   (date + category + amount + description) and a matching index, plus a data migration
   decision for existing rows. Left for a follow-up change, not silently fixed in the
   audit, because the key choice affects real financial data.
2. **Per-keyword ad metrics still aggregate to campaign-day grain.** (Medium, documented
   known gap.) `KeywordDailyMetric` holds research demand/competition, not ad
   performance; the analyst reports DATA INSUFFICIENT for keyword ad-performance
   questions rather than inventing numbers. Honest, but the Keywords page cannot show
   real per-keyword ad spend/sales yet. Requires a new `KeywordAdDailyMetric` model and
   parser changes — a feature, not a bug fix.
3. **Settings "Save preferences" only shows a toast.** (Low.) Theme/currency/marketplace
   are applied immediately via context and the theme persists in localStorage; preferences
   are not persisted to the server/workspace, so the button over-promises slightly.
   Left because the current behaviour is harmless and the fix (a preferences endpoint)
   is out of audit scope.
4. **RawRecord cap 10,000 rows/import; scheduler timers are single-instance; Mongo lock
   only prevents overlap; Vercel Hobby functions cap at 10 s per invocation** (cold start
   + Mongo connect can take a few seconds; very large file imports may hit the cap —
   split big files). (Low, pre-existing documented limitations.) No change made.
5. **Google Trends live fetch is experimental/unverified and may be blocked or
   rate-limited; Amazon Ads still needs Waha's API registration/approval; password-reset
   emails need an email provider in production.** (Low, pre-existing.) These are
   integration realities, not code defects; the app reports them honestly (§2 check 14).

## 7. What was NOT changed

- No mock or demo data was added to make any test pass. The demo seed remains separate
  and unreachable from the UI.
- No Amazon passwords are requested or stored; imports remain file-based.
- No production data was touched; all audit testing ran against `mongodb-memory-server`.
- No secrets, credentials, or connection strings are in this report or in the changed code.
