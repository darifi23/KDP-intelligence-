# KDP Intelligence — Implementation Plan

Product: **KDP Intelligence** — Amazon KDP analytics, ads, research, finance and
AI platform. Single private user first, architected for multi-user SaaS.
Repo: `darifi23/KDP-intelligence-` (public, `main`). Stack: React+Vite (JS only)
+ Tailwind + Express + MongoDB/Mongoose, `/api/v1`, JWT HTTP-only cookies.

## Architecture

```
Browser (React) ── /api/v1 ── Express (routes → services → Mongoose → MongoDB)
                              ├─ parsers/      CSV/XLSX import pipeline
                              ├─ integrations/ adapter registry (honest status)
                              ├─ ai/           deterministic analyst + LLM prose (optional)
                              └─ jobs/         Mongo-persisted lightweight scheduler
```

- Controllers are thin; business logic lives in `server/src/services/`.
- All money math lives in one place: `server/src/utils/analytics.js`
  (pure functions, unit-tested). Frontend never recomputes business metrics
  from raw rows except for display formatting.
- Every workspace-owned document has `workspaceId`; auth middleware resolves
  the workspace from `x-workspace-id` / `?workspaceId=` / body and verifies
  membership. Cross-workspace access is rejected.
- Response envelope everywhere: `{ success, data, meta, error }`.

## Phase status

| Phase | Scope | Status |
| --- | --- | --- |
| 0 — Foundation | Monorepo, env examples, gitignore, docs, app boots | ✅ Done |
| 1 — Design system | Sidebar/header, dark+light themes, reusable UI, responsive layout, filters | ✅ Done |
| 2 — Backend & DB | Auth, users/workspaces, 31 Mongoose models, routes, validation, error handling | ✅ Done |
| 3 — KDP analytics | Report imports, parsers, sales/royalty/KENP normalization, sales + finance analytics | ✅ Done (import pipeline wired to upload endpoint; verified by unit tests + parser smoke test, not yet against a live DB write) |
| 4 — Advertising | Ads adapters, campaign import, campaign/keyword/search-term dashboards, ACOS/ROAS | ✅ Done (import + metrics; Ads API adapter is an honest not-configured stub until credentials exist) |
| 5 — Market intelligence | Trend connectors, keyword research, niche analysis, competitor tracking + snapshots | ✅ Done — Trend model has the full prompt field set; KeywordDailyMetric model + history endpoints; Google Trends / Reddit live fetch env-gated (experimental, unverified against live endpoints — see log) |
| 6 — AI & automation | AI provider layer, AI Analyst, scheduled tasks, notifications, reports | ✅ Done — LLM prose wired (mode labelled `llm`/`deterministic`); Mongo-locked scheduler boots at startup; royalty dedupe rule; RawRecord + reprocess; FX fallback chain; expense CSV import; token-based password reset |
| 7 — Testing & deployment | Unit/API/DB tests, security checks, import validation, prod config, deployment docs | ✅ Done — 62 tests incl. 16 DB-backed; client code-split (entry 32.7 kB, was 868 kB); deployment docs rewritten for existing Atlas cluster + Vercel + Render |

## Modules (routes)

| Module | Route | Backend |
| --- | --- | --- |
| Executive Dashboard | `/dashboard` | `GET /dashboard/overview`, `/performance`, `/top-books` (+ `/summary` alias) |
| Sales & Royalties | `/sales` | `GET /sales`, `/summary`, `/royalties`, `/kenp`, `/by-book`, `/export` |
| Advertising | `/advertising` | `GET /advertising/campaigns`, `/metrics`, `/keywords`, `/search-terms` |
| Trend Radar | `/trends` | `GET /trends`, `/:id`, `/opportunities`, `/categories` |
| Keywords / Research | `/keywords`, `/research` | `GET /research/keywords`, `POST /research/analyze`, `POST/GET/DELETE /research/keywords/:id`, `GET /research/niches` |
| Competitors | `/competitors` | `GET/POST /research/competitors`, `GET/PUT/DELETE /research/competitors/:id`, `GET /research/competitors/compare` |
| Books | `/books`, `/books/:id` | Full CRUD, `PATCH /books/:id/status` (11-step workflow), `GET /books/:id/performance` |
| Finance | `/finance` | `GET /finance/overview`, `/pnl`, `GET/POST/DELETE /finance/expenses` |
| AI Analyst | `/ai-analyst` | `POST /ai/analyze`, `POST /ai/ask`, `GET /ai/insights`, `/ai/recommendations`, `/ai/reports` |
| Automation | `/automation` | `GET /automation/status|jobs|sync-jobs|integrations|logs|import-history`, `POST /automation/sync`, `POST /automation/integrations/:provider/connect|disconnect` |
| Imports | `/imports` | `POST /imports/upload`, `GET /imports/history`, `GET/DELETE /imports/:id` |
| Auth | `/login`, `/register`, `/reset-password` | `POST /auth/register|login|logout`, `GET /auth/me`, `POST /auth/forgot-password` + `POST /auth/reset-password` (token-based, SHA-256 hashed token + 1h expiry, single-use; dev-only reset URL in non-production — no email provider yet, so production delivery needs one) |

## Database — 31 collections

users, workspaces, memberships, integrations, marketplaces, books,
bookIdentifiers, salesRecords, royaltyRecords, kenpRecords, adProfiles,
campaigns, adGroups, keywordTargets, searchTerms, adDailyMetrics, trends,
trendSnapshots, keywords, keywordDailyMetrics, niches, competitors,
competitorSnapshots, expenses, exchangeRates, aiInsights, notifications,
syncJobs, importJobs, rawRecords, auditLogs.
See [docs/database.md](docs/database.md).

## Known gaps (do not hide)

1. **No live verification against real external sources yet** — Google
   Trends live fetch is experimental (undocumented endpoint, may 429/block);
   FX Frankfurter hosts 404'd via the text-fetch proxy (fallback chain
   proven only with mocked fetch); Amazon Ads API needs registration/
   approval and credentials. All three report honest status/errors and
   never invent data.
2. **No production deployment yet** — needs Vercel + Node host + Waha's
   existing Atlas cluster (see `docs/deployment.md`); verification used
   mongodb-memory-server.
3. **Password reset delivery:** the token flow is fully implemented, but
   with no email provider a production user cannot receive the reset link
   — it needs an email provider or an admin handing out the link.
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
   the upsert filter (no unique index on `Expense`); a duplicate could
   theoretically slip through if values are stored with different
   representations. (Confirmed again by the 2026-12-07/08 QA audit; left
   open deliberately — choosing the dedupe key affects real financial data.)
8. **Client bundle:** entry is now 34.79 kB, but the recharts vendor chunk
   is 424.68 kB and loads on first chart-page visit; further splitting
   (per-chart lazy loading) is possible later.
9. **QA audit 2026-12-07/08** (`docs/AUDIT_REPORT.md`): 1 critical + 7 high +
   2 medium + 3 low issues found and fixed (garbage import 500; sales gross
   revenue ignored; royalty duplicate after status change; Ads metrics
   collapsed across marketplaces; currency filter display-only; dashboard
   ACOS/ROAS from royalties; phantom Orders KPI; three different Net Profit
   definitions; static notifications bell; no expense import in the UI;
   hardcoded cookie name; missing `GET /api/v1`; hardcoded profile name).
   Verification after fixes: server tests 85/85, e2e smoke 9/9, client build
   succeeds. **Atlas manual step before/after deploy:** drop the old
   `RoyaltyRecord` unique index on `(workspaceId, asin, marketplace, date,
   status)` and the old `AdDailyMetric` unique index on `(workspaceId,
   campaignId, date)` so the new indexes take effect.

## Next steps (in order)

1. Deploy: Vercel (client) + Vercel serverless backend (`server/api/index.js`,
   no card required — Render needs a card on file even for Free) + Waha's
   existing MongoDB Atlas cluster — see `docs/deployment.md`. Waha's Atlas
   connection string is NOT in the repo; it goes into the backend host's
   env vars.
2. First live runs: a single `POST /trends/sync` (Google Trends, env-gated)
   and an `fx-rates` sync job, to confirm the real endpoints.
3. Configure an email provider for password-reset delivery (optional).
4. Configure Amazon Ads API credentials and test a real sync (optional).
