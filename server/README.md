# KDP Intelligence — Server

Node.js + Express (ES Modules) + MongoDB/Mongoose REST API at `/api/v1`.
JWT auth via secure HTTP-only cookie (`kdp_token`). All routes except
`POST /auth/register` and `POST /auth/login` require auth + workspace scope
(header `x-workspace-id`, or `?workspaceId=`; defaults to the user's first workspace).

## Setup
```bash
cp .env.example .env   # fill in MONGODB_URI + a long JWT_SECRET
npm install
npm run dev            # nodemon on PORT (default 5000)
npm test               # vitest — pure-function tests, no DB needed
```

## Tests & MongoDB
`server/tests/` only tests pure functions (`utils/analytics.js`,
`utils/importValidation.js`) — they run without MongoDB. Service/route tests
that need MongoDB are not included yet; to add them, run MongoDB locally
(or `mongodb-memory-server`) and set `MONGODB_URI` to a test database.

## Notes
- Money is stored as `Decimal128`; see `src/utils/money.js`.
- Analytics formulas live once in `src/utils/analytics.js` — services use them, never duplicate them.
- `src/ai/`, `src/parsers/`, `src/integrations/`, `src/jobs/` are owned by other
  agents. `src/ai/index.js` is a stub; the import/sync endpoints honestly
  return 202 "queued, not yet implemented" until those agents land.
- No demo seed here — that belongs to the seed agent (`scripts/seed-demo.js`).
