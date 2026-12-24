# KDP Intelligence

**Your Amazon Publishing Intelligence & Growth Platform.**

A production-oriented, modular web application for Amazon KDP publishers: sales and
royalty analytics, Amazon Ads intelligence, global trend radar, keyword and niche
research, competitor tracking, book portfolio management, financial intelligence,
an AI business analyst, and an automation center.

> Status: **Phases 0–7 complete, QA-audited and live on Vercel (85/85
> server tests, 9/9 e2e smoke, client build succeeds).**
> Frontend: https://kdp-intelligence-frontend.vercel.app/ — backend:
> https://kdp-intelligence-backend.vercel.app/ (`/health` returns 200).
> Phases 5–7 were finished 2026-12-07; a full QA audit followed on
> 2026-12-07/08 — see [docs/AUDIT_REPORT.md](docs/AUDIT_REPORT.md) and
> [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) for exactly what is done, what is
> wired, and what is still pending (including dropping two old Atlas unique
> indexes, Google Trends being experimental, Amazon Ads needing API
> approval, and password-reset emails needing a production email provider).
> No feature claims to work until it is implemented and tested; integrations
> that are not configured report **Not Connected** honestly instead of
> inventing data.

## Repository

- GitHub: [`darifi23/KDP-intelligence-`](https://github.com/darifi23/KDP-intelligence-)
  (public, `main` branch)
- Local source: this directory. Do not commit `node_modules/`, `dist/` or `.env`.

## Tech stack

| Layer | Stack |
| --- | --- |
| Frontend | React 18 + Vite, JavaScript only (no TypeScript), Tailwind CSS, shadcn/ui-style components, Lucide Icons, React Router, Recharts, TanStack Query, React Hook Form + Zod |
| Backend | Node.js 20+ + Express.js, ES Modules, MongoDB + Mongoose, REST API `/api/v1`, JWT in secure HTTP-only cookies, bcrypt, Zod |
| Data | CSV parsing, ExcelJS, Mongo-persisted lightweight job scheduler (no Redis/Kubernetes) |
| AI | Provider-independent LLM layer, env-configured, never hardcodes keys |

## Project structure

```
kdp-intelligence/
├── client/                 # React + Vite frontend (src/pages, src/components, src/services)
├── server/                 # Express + Mongoose backend
│   ├── src/
│   │   ├── config/         # env (Zod-validated), MongoDB connection
│   │   ├── middleware/     # auth, validation, rate limiting, uploads, errors
│   │   ├── models/         # all 31 Mongoose collections
│   │   ├── routes/         # /api/v1 routes (auth, dashboard, books, sales, ...)
│   │   ├── services/       # business logic (controllers stay thin)
│   │   ├── parsers/        # CSV/XLSX import pipeline, column mappings, dedupe
│   │   ├── integrations/   # KDP (CSV-first), Amazon Ads, Google Trends, Reddit, FX, AI
│   │   ├── ai/             # deterministic analyst, opportunity scorer, reports
│   │   ├── jobs/           # lightweight scheduler, sync jobs, notifications
│   │   └── utils/          # analytics (ACOS/ROAS/net profit), money, pagination
│   ├── scripts/seed-demo.js # DEMO data only — requires DEMO_SEED=true, never in production
│   └── tests/              # vitest: analytics + import validation
├── docs/                   # api.md, database.md, deployment.md
├── IMPLEMENTATION_PLAN.md  # phases 0–7 plan and status
├── DEVELOPMENT_LOG.md      # build log, verification results, known limitations
└── .env.example            # every variable the app reads (placeholders only)
```

## Quick start

```bash
# 1. Backend
cd server
cp .env.example .env        # fill MONGODB_URI + JWT_SECRET (min 16 chars)
npm install
npm test                    # unit tests (no DB needed)
npm run dev                 # http://localhost:5000

# 2. Frontend (new terminal)
cd client
cp .env.example .env        # VITE_API_URL=http://localhost:5000/api/v1
npm install
npm run dev                 # http://localhost:5173
npm run build               # production build
```

MongoDB: local `mongod` or MongoDB Atlas (free tier). No other infrastructure
is required — no Redis, no Kubernetes.

## First use

1. Register at `/register` — this creates your user, your workspace, and your
   owner membership.
2. Go to **Imports** and upload a KDP royalty report (CSV) and/or an Amazon Ads
   report (CSV/XLSX). CSV/XLSX import is the first-class integration: Amazon
   KDP has no universal public API for publisher reporting data.
3. Dashboards, sales, advertising, finance and the AI Analyst all read from
   your imported data. With no data they show honest empty states and the AI
   Analyst reports **DATA INSUFFICIENT** — it never invents numbers.

## Key business rules (enforced in code)

- **Net Profit = Finalized Royalties − Advertising Expenses − Other Expenses**
  (`server/src/utils/analytics.js` — pure, tested functions).
- **Royalty dedupe:** for a given book + marketplace + calendar month, a
  `RoyaltyRecord` wins and `SalesRecord.royalty` for that month is
  superseded; with no royalty record, sales royalty counts as an estimate
  (single source of truth: `server/src/utils/royaltyTotals.js`).
- Estimated royalties are never mixed with finalized royalties.
- Ad-attributed sales are never counted as KDP royalties.
- ACOS / ROAS / CTR / CPC / conversion rate return `null` on zero denominators.
- Money is stored as `Decimal128` with the original currency kept; historical
  values are never overwritten with current exchange rates.
- Every workspace-owned record carries `workspaceId`; routes enforce workspace
  isolation. Demo data lives only in `server/scripts/seed-demo.js` and is
  never mixed with real data.

## API

Versioned under `/api/v1` — see [docs/api.md](docs/api.md).
Consistent envelope: `{ success, data, meta, error }`.

## Documentation

- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — architecture + phase plan
- [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) — what was built, verified, pending
- [docs/api.md](docs/api.md) — REST API reference
- [docs/database.md](docs/database.md) — collections, indexes, money handling
- [docs/deployment.md](docs/deployment.md) — GitHub / Vercel / backend / Atlas
- [server/README.md](server/README.md) — backend notes
- [server/src/parsers/README.md](server/src/parsers/README.md) — import pipeline
- [server/src/ai/README.md](server/src/ai/README.md) — AI analyst + scoring

## License

Private project — all rights reserved.
