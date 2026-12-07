# KDP Intelligence — Deployment

Free/low-cost tiers first. No Redis, no Kubernetes.

## Components

| Piece | Suggested hosting | Notes |
| --- | --- | --- |
| Frontend (`client/`) | Vercel (free tier) | Static Vite build; set `VITE_API_URL` to the API origin |
| Backend (`server/`) | Render / Railway / Fly.io free tier (Node.js) | `npm install && npm start`; needs `MONGODB_URI`, `JWT_SECRET` |
| Database | MongoDB Atlas (free M0) | Allow the backend host's IP (or 0.0.0.0/0 for a hobby deploy) |
| File storage | None required initially | Uploads are parsed in memory (multer memory storage, 10 MB default) |

## Environment variables

Copy `server/.env.example` → `server/.env` and `client/.env.example` →
`client/.env`. Never commit `.env`. Never put secrets in frontend code.

Server (see `server/.env.example` for the full list):

```env
NODE_ENV=production
PORT=5000
CLIENT_URL=https://your-frontend.vercel.app
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/kdp-intelligence
JWT_SECRET=<random string, min 16 chars>
JWT_EXPIRES_IN=7d
AI_PROVIDER=none            # openai | anthropic | none
AI_API_KEY=                 # only when AI_PROVIDER != none
AI_API_BASE_URL=            # optional, OpenAI-compatible endpoint
AI_MODEL=
UPLOAD_MAX_MB=10
```

Client:

```env
VITE_API_URL=https://your-api-host/api/v1
```

## Build & run

```bash
# Backend
cd server && npm install && npm test && npm start

# Frontend
cd client && npm install && npm run build   # output: dist/
```

Vercel: import the repo, set root directory to `client/`, build command
`npm run build`, output `dist/`, env `VITE_API_URL`.

## First-run checklist

1. Deploy backend, confirm `GET /health` returns `{ status: "ok" }`.
2. Deploy frontend, register the first user (creates workspace + owner).
3. Upload a KDP royalty CSV in Imports; check the job completes and the
   dashboard shows data.
4. Set `AI_PROVIDER`/`AI_API_KEY` only if LLM prose is wanted — the
   deterministic analyst works without it.
5. Amazon Ads API: requires separate registration/approval; until credentials
   are set the adapter reports Not Connected and Ads data comes from CSV/XLSX
   report imports.

## Backups & security

- Atlas automated backups (M0: manual export via `mongodump` / Atlas UI).
- Keep `JWT_SECRET` long and random; rotate if leaked.
- CORS allows only `CLIENT_URL`; cookies are HTTP-only, `secure` in
  production, `sameSite` set by the app.
- Rate limits: general API, stricter auth/upload limits (see
  `server/src/middleware/rateLimit.js`).
