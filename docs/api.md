# KDP Intelligence — API Reference

Base URL: `/api/v1`. All responses use the envelope
`{ success: true, data, meta, error: null }` (errors: `success: false`,
`error: { message, code }`). Auth: JWT in the secure HTTP-only `kdp_token`
cookie (Bearer fallback accepted). All routes except `POST /auth/register`
and `POST /auth/login` require auth; workspace scope is resolved from
`x-workspace-id` / `?workspaceId=` / body and verified against membership.

Pagination: `?page=&limit=` (default 20, max 100). Date filters:
`?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` (also `?preset=last30days` where
supported). Marketplace filter: `?marketplace=amazon.com`.

## Auth

| Method | Endpoint | Notes |
| --- | --- | --- |
| POST | `/auth/register` | `{ name, email, password, workspaceName? }` → creates user + workspace + owner membership, sets cookie |
| POST | `/auth/login` | `{ email, password }` → sets cookie |
| POST | `/auth/logout` | Clears cookie |
| GET | `/auth/me` | `{ user, workspaces }` |
| POST | `/auth/forgot-password` | `{ email }` → always the same generic message (never reveals whether the email exists). Generates a crypto-random token, stores only its SHA-256 hash + 1h expiry. No email provider: in non-production only, the response also returns `devResetUrl` (labelled dev-only) |
| POST | `/auth/reset-password` | `{ token, newPassword }` → verifies hash + expiry, sets the new password, single-use token is cleared. In production the reset link can only reach the user via an email provider (not yet configured) or an admin handing out the link |

## Dashboard

| Method | Endpoint |
| --- | --- |
| GET | `/dashboard/overview` (KPIs; `/dashboard/summary` is an alias) |
| GET | `/dashboard/performance` (`{ series: [{ date, units, revenue, adSpend, royalty, estimated, finalized, netProfit }] }`) |
| GET | `/dashboard/top-books` |

Overview returns `{ units, revenue, totalRoyalties, finalizedRoyalties,
kenpPages, bookCount, advertising: { impressions, clicks, spend, sales,
orders, ctr, cpc, acos, roas, conversionRate }, expenses, netProfit,
profitMargin, hasData }`.

## Books

`GET /books`, `POST /books`, `GET /books/:id`, `PUT|PATCH /books/:id`,
`PATCH /books/:id/status`, `GET /books/:id/performance`, `DELETE /books/:id`.
Status workflow: `Research, Idea, Planning, Writing, Editing, Design, Ready,
Published, Advertising, Scaling, Archived`.

## Sales

`GET /sales`, `GET /sales/summary` (units, revenue, estimated/finalized
royalties, KENP, byMarketplace, byFormat), `GET /sales/royalties`,
`GET /sales/kenp`, `GET /sales/by-book`, `GET /sales/export?format=csv|xlsx`.

## Advertising

`GET /advertising/campaigns`, `GET /advertising/metrics` (totals + per-campaign
breakdown; `/advertising/summary` and `/advertising/performance` are aliases),
`GET /advertising/keywords`, `GET /advertising/search-terms`.
Formulas (safe on zero denominators): CTR = clicks/impressions,
CPC = spend/clicks, ACOS = spend/sales, ROAS = sales/spend,
Conversion = orders/clicks, Break-even ACOS = royalty per sale / sales per sale.

## Trends / Research

`GET /trends`, `GET /trends/:id`, `GET /trends/opportunities`,
`GET /trends/categories`, `POST /trends/sync` (`{ source: "google-trends"|"reddit", term, geo?, timeframe?, subreddits? }` — one live fetch, then stores Trend + snapshots; Google Trends is experimental, env-gated by `GOOGLE_TRENDS_ENABLED=true`, and reports honest errors on 429/blocks, never fabricated data), `GET /research/keywords`,
`POST /research/analyze` (`{ keyword, marketplace? }` — returns stored data
or an honest no-data message), `POST /research/keywords`,
`GET|DELETE /research/keywords/:id`,
`GET /research/keywords/:id/history` (`?marketplace=&from=&to=` — daily
metrics for one keyword; `{ keyword, marketplace, count, hasData, metrics }`),
`POST /research/keywords/:id/daily-metrics` (upsert one day of metrics:
`{ date?, demandEstimate?, competition?, trendDirection?, source?,
confidence? }` — same keyword + marketplace + day updates, never duplicates),
`GET /research/niches`,
`GET|POST /research/competitors`, `GET /research/competitors/compare`,
`GET|PUT|DELETE /research/competitors/:id`.

## Finance

`GET /finance/overview` (finalized/total royalties, adSpend, otherExpenses,
netProfit, profitMargin, byCategory, payouts note),
`GET /finance/pnl` (monthly series), `GET|POST /finance/expenses`,
`DELETE /finance/expenses/:id`.
Net Profit = Finalized Royalties − Ad Spend − Other Expenses.

## AI

`POST /ai/analyze`, `POST /ai/ask` (`{ question }` — answered from real
aggregates only), `GET /ai/insights`, `GET /ai/recommendations`
(`{ recommendations, hasData, insufficientData }`), `GET /ai/reports`.
Every recommendation carries recommendation, supportingData, reasoning,
confidence, expectedImpact, timePeriod, sources, and `mode` (`llm` when an
LLM provider is configured via `AI_PROVIDER`/`AI_API_KEY`, otherwise
`deterministic`) + `provider`. The deterministic analyst always runs on real
aggregates; LLM prose is an optional bonus on top and is labelled as such.
With no data the response says DATA INSUFFICIENT.

## Automation / Imports

`GET /automation/status`, `GET /automation/jobs`, `GET /automation/sync-jobs`,
`GET /automation/integrations`, `GET /automation/logs`,
`GET /automation/import-history`, `POST /automation/sync`
(`{ kind }` — runs the sync job now), `POST /automation/integrations/:provider/connect|disconnect`
(only `csv-import` can connect from the UI; API integrations need env
credentials and return 400 otherwise).
`POST /imports/upload?kind=sales|royalties|kenp|advertising|expenses`
(multipart `file`; runs the import pipeline and returns the ImportJob with
inserted/skipped/error counts), `GET /imports/history`, `GET|DELETE /imports/:id`,
`POST /imports/:id/reprocess` (re-runs normalization/dedupe from the stored
RawRecords — no re-upload needed; capped at 10,000 stored rows per import).
Expense files are parsed by a real CSV parser (date, category, description,
amount, currency); invalid rows are reported in ImportJob errors.

## Errors

400 validation / 401 unauthenticated / 403 forbidden or cross-workspace /
404 not found / 409 duplicate (e.g. duplicate competitor ASIN, duplicate
keyword) / 429 rate limited / 500 server error. Error bodies never leak
stack traces or secrets.
