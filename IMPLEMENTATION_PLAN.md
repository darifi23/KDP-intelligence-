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
| 2 — Backend & DB | Auth, users/workspaces, 29 Mongoose models, routes, validation, error handling | ✅ Done |
| 3 — KDP analytics | Report imports, parsers, sales/royalty/KENP normalization, sales + finance analytics | ✅ Done (import pipeline wired to upload endpoint; verified by unit tests + parser smoke test, not yet against a live DB write) |
| 4 — Advertising | Ads adapters, campaign import, campaign/keyword/search-term dashboards, ACOS/ROAS | ✅ Done (import + metrics; Ads API adapter is an honest not-configured stub until credentials exist) |
| 5 — Market intelligence | Trend connectors, keyword research, niche analysis, competitor tracking + snapshots | ⚠️ Partial — models, routes, services, opportunity scorer and adapters exist; live trend/Reddit fetching is env-gated and untested against live sources; Trend model stores a subset of the prompt's fields (no description/sourceUrl/growth history yet); no KeywordDailyMetric model (keyword daily metrics aggregate to campaign-day grain) |
| 6 — AI & automation | AI provider layer, AI Analyst, scheduled tasks, notifications, reports | ⚠️ Partial — deterministic analyst + scorer + reports + scheduler + sync jobs + notifications implemented; LLM prose is optional and env-gated; scheduler is single-instance in-process; automation starts on demand via `/automation/sync`, not per-workspace at boot |
| 7 — Testing & deployment | Unit/API/DB tests, security checks, import validation, prod config, deployment docs | ⚠️ Partial — 15 unit tests pass (analytics + import validation); no DB-backed integration tests yet (no Mongo in build env); deployment docs written; production hardening checklist in DEVELOPMENT_LOG.md |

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
| Auth | `/login`, `/register` | `POST /auth/register|login|logout`, `GET /auth/me`, `POST /auth/forgot-password` (501: no email provider configured yet) |

## Database — 29 collections

users, workspaces, memberships, integrations, marketplaces, books,
bookIdentifiers, salesRecords, royaltyRecords, kenpRecords, adProfiles,
campaigns, adGroups, keywordTargets, searchTerms, adDailyMetrics, trends,
trendSnapshots, keywords, niches, competitors, competitorSnapshots, expenses,
exchangeRates, aiInsights, notifications, syncJobs, importJobs, auditLogs.
See [docs/database.md](docs/database.md).

## Known gaps (do not hide)

1. **No live-DB verification yet** — no MongoDB was available in the build
   environment. Unit tests (15/15) and parser smoke tests pass; DB-backed
   flows (register → import → dashboard) need one run against a dev MongoDB.
2. **No `RawRecord` model** — `reprocessImport()` throws a clear error;
   invalid rows are kept (capped at 50) in `ImportJob.errors`.
3. **No `KeywordDailyMetric` model** — keyword daily metrics aggregate to
   campaign-day grain; the analyst reports DATA INSUFFICIENT for keyword
   questions until it exists.
4. **Amazon Ads API** needs registration/approval and credentials; the adapter
   reports not-configured until then. Amazon KDP has no public reporting API —
   CSV/XLSX import is the supported path.
5. **Scheduler is single-instance** (in-process overlap lock only).
6. **Trend model is a subset** of the prompt's field list (see Phase 5 above).
7. **Password reset** returns 501 (no email provider configured).
8. **Expense report files** have no parser — recorded as queued with an honest
   message; expenses are entered manually in Finance.

## Next steps (in order)

1. Run against a dev MongoDB: register, import the sample KDP + Ads reports,
   verify dashboard/AI/finance end-to-end.
2. Add DB-backed integration tests (mongodb-memory-server) for auth, import,
   and dashboard flows.
3. Add `RawRecord` + `KeywordDailyMetric` models and wire reprocessing.
4. Expand the Trend model to the full prompt field list.
5. Configure an email provider and implement password reset.
6. Configure Amazon Ads API credentials and test a real sync.
7. Deploy: Vercel (client) + Node host (server) + MongoDB Atlas — see
   [docs/deployment.md](docs/deployment.md).
