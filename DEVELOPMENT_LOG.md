# KDP Intelligence — Development Log

Repo target: `darifi23/KDP-intelligence-` (public, `main`, empty when verified
2026-12-07). Local source: `~/workspace/kdp-intelligence/`. **Nothing in this
directory has been pushed to GitHub by the build agent** — the parent agent
pushes after verification.

## Build history

### 2026-12-07 — Phase 0–1 (foundation + design system)
- Monorepo scaffolded: `client/` (React 18 + Vite, JS only, Tailwind,
  shadcn-style UI, Lucide, React Router, Recharts, TanStack Query,
  React Hook Form + Zod) and `server/` (Express, ES Modules, Mongoose).
- Dark premium theme (deep navy/charcoal, emerald accents) + full Light Mode,
  collapsible sidebar, top nav, global date/marketplace/currency filters,
  notifications, profile menu, global search, responsive mobile nav.
- All 10 module pages built with real API wiring and honest loading / empty /
  error states.

### 2026-12-07 — Phase 2 (backend + database)
- JWT auth via HTTP-only `kdp_token` cookie + bcrypt, workspace creation on
  register, membership + workspace-scope middleware, Zod validation, rate
  limiting, helmet, centralized error handling, consistent
  `{ success, data, meta, error }` envelope.
- All 29 Mongoose models with `workspaceId`, indexes, unique compound
  indexes, `Decimal128` money, original-currency fields.
- Pure analytics utils (`ctr/cpc/acos/roas/conversionRate/breakEvenAcos/
  netProfit/profitMargin/roi`) — null on zero denominators, never Infinity/NaN.

### 2026-12-07 — Phases 3–4 (imports + advertising)
- CSV/XLSX import pipeline: streaming CSV parser, ExcelJS, per-report-type
  column mappings (never assumes shared headers), validation + error reports,
  SHA-256 dedupe keys, import preview, traceability to import batch, raw-row
  preservation in the pipeline result.
- Amazon Ads adapter interface (honest not-configured until credentials exist);
  campaign/keyword/search-term import and metrics.

### 2026-12-07 — Phases 5–6 (intelligence + AI + automation)
- Opportunity scorer 0–100 with explained formula (demand 30 / growth 25 /
  competition-inverse 20 / commercial 15 / seasonality 10, re-normalized when
  a component is missing).
- Deterministic AI analyst over real aggregates only; every recommendation
  carries recommendation, supportingData, reasoning, confidence,
  expectedImpact, timePeriod, sources; DATA INSUFFICIENT when data is missing.
- Lightweight Mongo-persisted scheduler (no Redis), sync jobs with retry,
  notifications, FX adapter (Frankfurter/ECB, append-only rates).
- Demo seed script (`server/scripts/seed-demo.js`): DEMO-only, requires
  `DEMO_SEED=true`, refuses in production, isolated demo workspace.

### 2026-12-07 — Integration pass (coordinator)
Fixed the mismatches the three parallel build streams left behind:
1. **Frontend guessed API paths** — services/pages now call the canonical
   backend routes (`/dashboard/overview`, `/advertising/metrics`,
   `/finance/overview|pnl`, `/research/keywords|competitors`, `/ai/ask`,
   `/automation/status|sync-jobs|import-history`, `/imports/upload|history`).
2. **Book status enum** — backend model/routes used `draft/live/...`; now the
   prompt's 11-step workflow (`Research…Archived`) end-to-end, incl. seed.
3. **Unwired stubs** — `POST /imports/upload` now runs the real import
   pipeline (`importService.createImport`); `POST /automation/sync` now runs
   the real scheduler via `triggerSync` and records failed syncs as failed;
   `GET /automation/status|integrations` merges stored + adapter statuses.
4. **Envelope reads** — pages now read `.data` (payload), not the envelope;
   AuthContext unwraps `.data.user`; Trends uses backend field `score`;
   Finance expense categories now match the backend enum (lowercase).
5. **SyncJob kind bug** — scheduler names (`fx-rates`, `trends`, …) are not
   in the SyncJob kind enum; the route now stores them as `full`.
6. **SyncJob message bug** — schema has `error`, not `message`; the route
   now sets `error` and returns the message in the response.
7. **Royalty blind spot** — `SalesRecord.royalty` was ignored by every
   total; overview/sales-summary/finance now include it in total royalties
   (never in finalized royalties — only a royalty report can confirm that).
8. Added missing endpoints: `/dashboard/summary`, `/sales/by-book`,
   `/sales/export` (CSV/XLSX), `/advertising/summary|performance`,
   `/finance/summary|pnl` (monthly series), `/ai/recommendations`, `/ai/ask`,
   `/trends/categories`, keyword CRUD, competitor PUT/DELETE/compare,
   `PATCH /books/:id/status`, `GET /books/:id/performance`,
   `/automation/status|sync-jobs|import-history`,
   `/automation/integrations/:provider/connect|disconnect`,
   `POST /auth/forgot-password` (501, no email provider yet).
9. Added `server/tests/api-smoke.test.js` and `server/scripts/e2e-smoke.mjs`
   (in-memory MongoDB end-to-end).

### 2026-12-07 — Phases 5–7 (market intelligence + AI/automation + testing/deployment)

**Phase 5 — Market intelligence (complete).** Trend model expanded to the
full master-prompt field set (topic, description, country, category, source,
sourceUrl, collectionDate, historicalInterest, growthRate, direction,
seasonality, publishingRelevance, competitionIndicators, aiOpportunityScore
+ scoreExplanation, with `name`/`score` kept as mirrored aliases). New
`KeywordDailyMetric` model (unique workspace+keyword+marketplace+date) with
`GET /research/keywords/:id/history` and `POST /research/keywords/:id/daily-metrics`.
New `POST /trends/sync` (google-trends | reddit): one live fetch, then
stores Trend + snapshots; Google Trends fetch is env-gated
(`GOOGLE_TRENDS_ENABLED=true`) and experimental — the endpoint is
undocumented and may 429/block, reported honestly, never fabricated.
Reddit engagement is stored as competition indicators only, never as a
demand estimate or opportunity score. 21 scorer/model/adapter tests.

**Phase 6 — AI & automation (complete).** LLM layer wired: when an LLM
provider is configured (`AI_PROVIDER`/`AI_API_KEY`, 30 s timeout via
`AI_TIMEOUT_MS`), the analyst calls it for prose on top of the deterministic
analysis; every insight records `mode: 'llm' | 'deterministic'` + provider,
and falls back honestly when not configured. Scheduler: Mongo-backed
overlap lock (per-workspace, stale-lock reaping), retry with backoff and
`retryCount`/`lastError` on jobs, `bootAutomation()` wired into
`src/index.js` after `connectDB()` (guarded, never crashes boot).
Fixes: (1) royalty double-count — `server/src/utils/royaltyTotals.js` is the
single rule: per book + marketplace + calendar month, a `RoyaltyRecord`
wins and `SalesRecord.royalty` is superseded; without one, sales royalty
counts as an estimate; applied in dashboard, sales, finance and AI
aggregates. (2) `RawRecord` model — every import stores verbatim rows
(capped at 10,000), `POST /imports/:id/reprocess` re-runs normalization/
dedupe from them. (3) FX: Frankfurter tries `.dev` then `.app`, then ECB;
sync stores only fresh rates and throws (job fails) when 0 are stored —
stale rates are never silently served. (4) Expense CSV import is real
(date/category/description/amount/currency; invalid rows reported).
(5) Password reset is real and token-based: SHA-256-hashed token + 1 h
expiry, single-use, generic message either way; dev-only reset URL in
non-production (no email provider yet, so production delivery needs one).
Client: new `/reset-password` page, wired as a lazy route.

**Phase 7 — Testing & deployment (complete).** DB-backed tests added
(`tests/db.test.js`, 14 tests: sales/royalty totals, ACOS/ROAS, import
dedupe, workspace isolation, auth hashing/login) and reprocess tests
(`tests/reprocess.test.js`, 2 tests). Client code-split: all pages lazy
(`React.lazy` + Suspense), vendor manualChunks — entry JS 32.72 kB
(was 868.27 kB), recharts chunk 424.68 kB loads only on chart pages.
`.env.example` files list every variable the app reads (incl.
`AI_TIMEOUT_MS`, `AI_ENABLED`, Ads + Trends vars; JWT_SECRET min 32 chars
per `env.js`). `docs/deployment.md` rewritten as a complete checklist:
Waha's **existing** Atlas cluster first (connection string is NOT in the
repo — it goes into the backend host's env vars), Vercel frontend
(root `client/`, `VITE_API_URL`), Render/Railway backend, env placement,
first-run verification, rollback/rotate-secrets.

**Coordinator integration fixes (2026-12-07).** Wired the two new models
into `models/index.js` (now 31 collections), `bootAutomation()` into
`src/index.js`, and the `/reset-password` lazy route into `App.jsx`.
Fixed two failing tests the workers left behind: the scorer test expected
grade `strong` for a 74.0 score (threshold is ≥ 75 — input corrected to
score 75.5), and the FX test asserted the *first* warn call carried the
"0 fresh rates" message (per-pair fallback warns come first — now checks
any warn call). **Found and fixed a real bug by live smoke-testing:**
`pipeline.reprocess()` threw unless the store had `loadRawRecords()`,
which the Mongoose store never implemented — every reprocess failed with
a 500. Fixed the guard (rows passed in are used directly) and added
`loadRawRecords()` to the store; also fixed reprocess's `skippedCount`
to include DB-level upsert skips (was 0 inserted + 0 skipped for an
already-imported file). Verified by HTTP: reprocess returns
`{ insertedCount: 0, skippedCount: 1 }` for an already-imported row.
Also fixed the stale `KeywordDailyMetric` gap note in
`importService.js` and updated `docs/database.md` / `docs/api.md` /
`IMPLEMENTATION_PLAN.md` / `README.md` (31 collections, reset + reprocess
routes, royalty rule, AI mode).

## Verification (commands run 2026-12-07, all in this directory)

| Check | Command | Result |
| --- | --- | --- |
| Server tests (final) | `cd server && npx vitest run` | **62/62 pass** (7 files: analytics 11, importValidation 4, api-smoke 4, trends 21, fxAdapter 6, db 14, reprocess 2) |
| E2E smoke (in-memory Mongo) | `cd server && node scripts/e2e-smoke.mjs` | **9/9 PASS** — same flow as before (register, sales+ads imports, overview 17 units, ACOS 42.86 / ROAS 2.33, AI analyze 2 recommendations, Ads sync fails honestly, duplicate import skipped) |
| Password-reset smoke | temp script (removed after run) | **9/9 PASS** — forgot-password generic message, unknown email reveals nothing, bad token rejected, valid token resets, token single-use, new password logs in, old password fails |
| Reprocess smoke (HTTP) | temp script (removed after run) | **2/2 PASS** — import 1 row, `POST /imports/:id/reprocess` → `{ insertedCount: 0, skippedCount: 1 }` |
| Client build | `cd client && npm run build` | **Succeeds** in ~11 s; entry `index` 32.72 kB (was 868.27 kB), `vendor-charts` 424.68 kB lazy; no warnings |
| Syntax | `node --check` on changed server files | All pass. |

### Earlier runs (Phases 0–4, 2026-12-07 — superseded by the final run above)

| Check | Command | Result |
| --- | --- | --- |
| Server unit tests | `cd server && npm test` | **19/19 pass** (analytics 11, import validation 4, API smoke 4) |
| E2E smoke (in-memory Mongo) | `cd server && node scripts/e2e-smoke.mjs` | **9/9 PASS** — register, sales+ads imports, overview (17 units, 2 books), ACOS 42.86 / ROAS 2.33, AI analyze (2 recommendations), Ads sync fails honestly, duplicate import skipped |
| Live E2E (manual run) | `node /tmp/kdp-e2e2.mjs` | Register → 3 sales + 2 royalty + 2 ads rows imported; overview revenue 154.83, totalRoyalties 40.30, netProfit −45.00 (finalized 0 − ad 45); export CSV correct; duplicate import skipped (0 inserted, 1 already in DB) |
| App smoke (no DB) | `node /tmp/app-smoke.mjs` | App builds, 73 route layers, `/health` OK, unauthenticated dashboard → 401, bad login → 400 validation |
| Parser smoke | `node verify-smoke.mjs` (temp, removed) | Pipeline detects report type, dedupes 1 duplicate, flags 1 invalid row; scorer returns explained 0–100 breakdown; analyst returns `dataInsufficient` on empty data |
| Client build | `cd client && npm install && npm run build` | **Succeeds** in ~11 s, 2278 modules, 868 KB JS / 241 KB gzip; one non-blocking warning (chunk > 500 KB — code-splitting later) |
| Syntax | `node --check` on every `server/src/**/*.js` | All pass. (`.jsx` files are not `node --check`-able; they are covered by the Vite build.) |
| Secrets scan | grep for keys/`.env`/private keys | None. Only test-only `password123` in `server/scripts/e2e-smoke.mjs` (test fixture, in-memory DB only). |

## Known limitations / pending work (after Phases 5–7)

1. **No production deployment yet** — needs Vercel + Node host + Waha's
   existing Atlas cluster (see `docs/deployment.md`); verification used
   mongodb-memory-server (devDependency).
2. **No live verification against real external sources** — Google Trends
   live fetch is experimental (undocumented endpoint, may 429/block);
   FX Frankfurter hosts 404'd via the text-fetch proxy (fallback chain
   proven only with mocked fetch); Amazon Ads API needs registration/
   approval and credentials. All report honest status/errors, never
   invented data.
3. **Password reset delivery:** token flow is implemented and tested, but
   with no email provider a production user cannot receive the reset link.
4. **Scheduler is single-instance for timers** (one process runs the
   ticks); the Mongo lock only guarantees a schedule never overlaps
   itself, across processes.
5. **RawRecord cap:** imports over 10,000 rows store only the first
   10,000 raw rows (noted on the ImportJob); reprocessing such a file
   misses tail rows.
6. **Per-keyword ad performance:** `KeywordDailyMetric` holds research
   demand/competition, not ad spend/clicks/orders — ads-keyword imports
   still aggregate to campaign-day grain in `AdDailyMetric`.
7. **Expense re-import dedupe** relies on a Decimal128 equality match in
   the upsert filter (no unique index on `Expense`).
8. **Client bundle:** entry is now 32.7 kB, but the recharts vendor chunk
   is 424.68 kB and loads on first chart-page visit.

## Pre-push checklist (for the parent agent)

- [x] 183 files, 1.4 MB total (incl. both `package-lock.json` files) — well
      under the 16 MiB / 2000-file limits. (Was 175 files at the Phase 0–4
      push; +8 new files in Phases 5–7: KeywordDailyMetric, RawRecord,
      royaltyTotals, ResetPassword page, trends/fxAdapter/db/reprocess tests.)
- [x] No `node_modules/`, no `dist/`, no `.env` in the tree (removed after
      the final verification runs).
- [x] `.gitignore` covers `node_modules/`, `dist/`, `.env`.
- [x] No secrets in the tree (scanned 2026-12-07 after Phases 5–7).
- [x] Directory is **not** a git checkout — parent pushes via the GitHub
      snapshot flow using the existing sync record
      (`~/workspace/kdp-intelligence.muse-github-snapshot-sync.json`,
      last commit 701fd59d83650d653a40264c4da934b0b6b2694f); the new/changed
      files must be re-selected for the next snapshot.

## 2026-12-07 — Vercel serverless backend (no card required)

Render requires a payment card on file even for its Free tier, so the
backend was adapted to deploy on Vercel serverless instead (Hobby tier,
no card). Added:
- `server/api/index.js` — Serverless Function entry reusing `createApp()`
  from `src/app.js` (no duplicated routes); lazy cached MongoDB connection
  (`ensureDb`, reuses warm mongoose connection); never calls `app.listen`
  or `bootAutomation` (scheduled timers cannot run in serverless;
  on-demand sync still works). Strips a `/api/index` rewrite prefix from
  req.url when Vercel hands it over, no-op otherwise.
- `server/vercel.json` — rewrites `/api/v1/*`, `/health`, `/` to
  `/api/index`; `maxDuration: 10` (Hobby cap).
- `server/tests/vercel-entry.test.js` — 7 tests: handler export, prefix
  stripping, warm-connection reuse, /health and real API routes served
  through the handler (via mongodb-memory-server), and no scheduler/listen.
- `server/.env.example` + `docs/deployment.md` (§2A) + `IMPLEMENTATION_PLAN.md`:
  Vercel-backend deploy steps and env vars (placeholders only).

Verification (2026-12-07): `node --check` on new files passes;
`cd server && npm test` 69/69 pass (was 62/62; +7 vercel-entry tests);
`node scripts/e2e-smoke.mjs` 9/9 pass; `cd client && npm run build`
succeeds (entry 32.72 kB, unchanged). `src/index.js` / `npm start`
long-running entry unchanged. No `.env` created, no real secrets in tree.

Remaining limitations of the Vercel backend: Hobby functions cap at 10 s
per invocation (cold start + Mongo connect can take a few seconds);
scheduled automation does not run (use on-demand sync); very large file
imports may hit the 10 s cap — split big files. After deploy, set the
frontend's `VITE_API_URL` to `https://<backend>.vercel.app/api/v1` and
redeploy the frontend (Vite embeds it at build time).

## 2026-12-07/08 — Full QA audit (Senior QA Engineer / Full-Stack Auditor)

Full audit of the whole application against the 15 requested checks
(routes, filters, charts, KPIs, imports, dedupe, finance/currency, Ads,
auth/isolation, states, responsive, API errors, demo values, integration
status, forms/buttons/exports). New end-to-end suite
`server/tests/audit.test.js` (16 tests) drives the real Express app against
mongodb-memory-server with realistic sample reports created for the audit
(KDP royalty/sales/KENP/expense CSVs, XLSX sales report via ExcelJS).
Full report: `docs/AUDIT_REPORT.md`.

**Critical (1, fixed):** garbage file import returned HTTP 500 — preview
failures now return 400 (`importService.js`).

**High (7, all fixed):**
- Sales gross revenue ignored the report's revenue column — `grossRevenue`
  variants added to the kdp-sales mapping; import uses the report value
  when present.
- Royalty duplicate after status change — `RoyaltyRecord` unique index no
  longer includes `status`; upsert filter no longer matches on status.
  **Atlas action:** drop the old unique index on
  `(workspaceId, asin, marketplace, date, status)`.
- Ads metrics collapsed across marketplaces — `AdDailyMetric` unique index
  now `(workspaceId, campaignId, marketplace, date)`; aggregation key and
  upsert filter include marketplace; the ads-campaign/keyword/search-term
  mappings had **no `marketplace` field at all** (root cause — the column
  was dropped during mapping). **Atlas action:** drop the old unique index
  on `(workspaceId, campaignId, date)`.
- Currency filter was display-only — new `server/src/utils/currency.js`
  converts at read time from stored `ExchangeRate` rows only; responses
  carry `currencies`, `mixedCurrency`, `conversion { to, applied,
  unconverted }`; unconverted amounts are reported, never silently mixed.
  Dashboard shows an amber banner naming them.
- Dashboard ACOS/ROAS were computed from royalties — now taken from the
  backend's attributed-ad-sales totals (`s.advertising.acos/roas`).
- Phantom "Orders" KPI/chart — removed from the Dashboard; Sales page now
  shows a "Records" stat; `salesSummary` no longer returns `orders: null`.
- Net Profit was defined three different ways — now canonical everywhere:
  **Net Profit = Finalized Royalties − Advertising Expenses − Other
  Expenses**; `monthlyPnl` and the performance series use finalized
  royalties and include other expenses; `financeOverview` counts `paid`
  as well as `finalized`.

**Medium (2, fixed):** notifications bell was a static placeholder — new
`GET /api/v1/notifications` routes + Topbar fetch with unread badge and
mark-all-read; Imports page had no expense-report option — added (backend
already supported it).

**Low (3, fixed):** auth cookie name hardcoded in `routes/auth.js` (now
`cookieName()` from middleware); `GET /api/v1` returned 404 (now a route
index); Topbar profile fallback showed a hardcoded personal name (now
"Account").

**Verification after fixes (2026-12-08 00:01 UTC):** `cd server && npm test`
**85/85 pass, 9 test files** (was 69/69; +16 audit tests);
`node scripts/e2e-smoke.mjs` **9/9 pass**; `cd client && npm run build`
succeeds (entry 34.79 kB, was 32.72 kB). Audit suite first run was 5/15,
second run 9/15 — the failing runs are what exposed the findings above.
Two test expectations were corrected because the app was right and the
test arithmetic was wrong (expense category `cover-design` is correctly
rejected — the enum is `cover`; `totalRoyalties` 24.08 not 19.88 because
B0BBB222222's 4.20 legitimately counts as an estimate). One unexplained
observation, recorded honestly in the audit report: an earlier vitest run
passed 9 tests while `financeService.js` contained a duplicate-import
syntax error (found later via plain `node --check` and fixed).

**Left open (reasons in `docs/AUDIT_REPORT.md` §6):** expense re-import
dedupe has no unique index; per-keyword ad metrics still aggregate to
campaign-day grain; Settings "Save preferences" only shows a toast;
RawRecord 10,000-row cap; Google Trends experimental; Amazon Ads needs
approval; password-reset emails need an email provider.

Nothing pushed, nothing deployed, no real `.env` created, no secrets in
the tree. Tree left clean and push-ready (`node_modules`/`dist` removed).
