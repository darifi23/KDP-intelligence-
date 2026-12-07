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

## Verification (commands run 2026-12-07, all in this directory)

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

## Known limitations / pending work

1. **No production deployment yet** — needs Vercel + Node host + Atlas
   (see `docs/deployment.md`); no MongoDB was available in the build
   environment, so verification used mongodb-memory-server (devDependency).
2. **Cross-report royalty double-count** — importing both a sales report and
   a monthly royalty report for the same period counts those royalties twice
   in totals (dedupe is per-collection). Users should import one authoritative
   royalty source per period, or totals should prefer RoyaltyRecord when
   present (future fix).
3. **No `RawRecord` model** — `reprocessImport()` throws a clear error;
   invalid rows kept (capped at 50) in `ImportJob.errors`.
4. **No `KeywordDailyMetric` model** — keyword daily metrics aggregate to
   campaign-day grain; analyst reports DATA INSUFFICIENT for keyword questions.
5. **FX sync** completed with 0 records in e2e (Frankfurter returned 404,
   ECB fallback attempted); FX rate persistence is unverified against a live
   source.
6. **Trend model is a subset** of the prompt's field list (no description,
   country, sourceUrl, growth history); live trend/Reddit fetching is
   env-gated and untested against live sources.
7. **Scheduler is single-instance** (in-process overlap lock only);
   automation starts on demand via `/automation/sync`, not per-workspace at boot.
8. **Password reset** returns 501 (no email provider configured).
9. **Expense report files** have no parser — recorded as queued with an
   honest message; expenses are entered manually in Finance.
10. **Client bundle** 868 KB JS — code-splitting recommended before production.
11. **No DB-backed tests in the default suite** — `npm test` is 19 fast tests;
    the live-DB e2e is `node scripts/e2e-smoke.mjs` (downloads a MongoDB
    binary on first run).

## Pre-push checklist (for the parent agent)

- [x] 174 files, 1.3 MB total (incl. both `package-lock.json` files) — well
      under the 16 MiB / 2000-file limits.
- [x] No `node_modules/`, no `dist/`, no `.env` in the tree.
- [x] `.gitignore` covers `node_modules/`, `dist/`, `.env`.
- [x] No secrets in the tree.
- [x] Directory is **not** a git checkout — parent must `git init` / add the
      remote `darifi23/KDP-intelligence-` and push to `main`.
