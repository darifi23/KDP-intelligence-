# KDP Intelligence — Deployment

Free/low-cost tiers first. No Redis, no Kubernetes.

## Components

| Piece | Hosting | Notes |
| --- | --- | --- |
| Frontend (`client/`) | Vercel (free tier) | Static Vite build; set `VITE_API_URL` to the API origin |
| Backend (`server/`) | Render free tier (or Railway) | Node.js service from `server/`; `npm install && npm start` |
| Database | MongoDB Atlas (Waha already has a cluster — see below) | Backend connects with `MONGODB_URI` |
| File storage | None required initially | Uploads are parsed in memory (multer memory storage, 10 MB default) |

## 0. Prerequisites

- Node.js 20+ and npm.
- A GitHub account with access to the repo (pushes only happen with Waha's go-ahead).
- MongoDB Atlas access (Waha already has a cluster — step 1).
- A Render (or Railway) account and a Vercel account.

## 1. Database — MongoDB Atlas (existing cluster first)

Waha already has a MongoDB Atlas cluster. **Use it — do not create a new
one unless the existing cluster is unusable** (fallback at the end of this
section). No connection string is stored in this repo; copy it from Atlas
each time you set up an environment, and never paste it into code, docs,
chat logs, or screenshots.

1. Log in to [MongoDB Atlas](https://cloud.mongodb.com) and open the
   existing project/cluster.
2. **Database user:** left menu → *Database Access* → confirm there is a
   database user for the app (or *Add New Database User*). Give it
   `readWrite` on the project (Atlas built-in role *Read and write to any
   database* is fine for this app). Note the username and password — the
   password is shown only once; if it is lost, reset it from this page.
3. **Network access:** left menu → *Network Access* → *Add IP Address*.
   Render's outbound IPs change, so for this hobby deploy allow
   `0.0.0.0/0` (all IPs) and rely on the database user's password for
   security. (Tightening this to Render's static IPs is a later hardening
   step, not a first-deploy blocker.)
4. **Connection string:** *Database* → *Connect* → *Drivers* (or
   *Compass*) → copy the `mongodb+srv://...` string. Replace `<password>`
   with the database user's password, and set the database name to
   `kdp-intelligence` (append `/kdp-intelligence` before the `?` query
   part if the string has no database name, e.g.
   `mongodb+srv://<user>:<password>@<cluster-host>/kdp-intelligence?retryWrites=true&w=majority`).
   For local development you may instead run MongoDB locally
   (`mongodb://localhost:27017/kdp-intelligence`).
5. Test the string locally before deploying: put it in `server/.env` as
   `MONGODB_URI` and run `cd server && npm start` — the log should show
   `MongoDB connected`.

**Fallback — create a new free M0 cluster (only if the existing cluster is
unusable):** *Database* → *Create* → *M0 Free* → pick a region close to
the backend (e.g. Frankfurt `eu-central-1` for Render's EU region) →
create the database user and network access as above → copy the
connection string as above.

## 2. Backend — Render (Node host)

Primary choice: Render free tier. (Railway works the same way — the
service is a plain Node app; see the Railway notes at the end of this
section.)

1. In Render: *New → Web Service* → connect the GitHub repo.
2. **Root directory:** `server` (Render builds/runs inside it).
3. **Build command:** `npm install`
4. **Start command:** `npm start` (runs `node src/index.js`).
5. **Instance type:** Free.
6. **Environment variables** (Render dashboard → *Environment* — never in
   code): set every variable listed in the *Server* column of the table
   in section 4 below. At minimum:
   `NODE_ENV=production`, `PORT` (Render sets this automatically — the app
   reads `env.PORT`, so leave Render's default), `CLIENT_URL` (the Vercel
   URL from step 3), `MONGODB_URI` (the Atlas string from step 1),
   `JWT_SECRET` (a long random string, **minimum 32 characters** — the app
   refuses to start with a shorter one).
7. Deploy. Watch the logs for `MongoDB connected` and
   `KDP Intelligence API listening on port …`.

Railway alternative: *New Project → Deploy from GitHub* → set the same
root directory (`server`), build/start commands, and env vars. Railway
also injects `PORT` automatically.

## 3. Frontend — Vercel

1. In Vercel: *Add New → Project* → import the GitHub repo.
2. **Root directory:** `client/`
3. **Framework preset:** Vite (auto-detected).
4. **Build command:** `npm run build`
5. **Output directory:** `dist/`
6. **Environment variable:** `VITE_API_URL=https://<your-render-service>.onrender.com/api/v1`
   (the Render backend URL from step 2, with `/api/v1` appended).
   Set it for *Production* (and *Preview* if you use preview deploys).
   **This is the only variable the frontend gets — see section 4.**
7. Deploy. Note the `https://<project>.vercel.app` URL and put it into the
   backend's `CLIENT_URL` (Render → *Environment* → redeploy, or set it
   before the first backend deploy if you already know it).

> Local dev equivalent: `client/.env` with
> `VITE_API_URL=http://localhost:5000/api/v1`; the Vite dev server also
> proxies `/api` to `http://localhost:5000` (see `client/vite.config.js`).

## 4. Environment variables — which goes where

| Variable | Server (Render) | Client (Vercel) | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | — | |
| `PORT` | Render sets it | — | App reads `env.PORT` |
| `CLIENT_URL` | `https://<app>.vercel.app` | — | CORS allow-list; must match the Vercel URL exactly |
| `MONGODB_URI` | Atlas `mongodb+srv://…/kdp-intelligence` | — | **Secret** |
| `JWT_SECRET` | long random string, ≥ 32 chars | — | **Secret**; generate with `openssl rand -base64 48` |
| `JWT_EXPIRES_IN` | `7d` | — | Optional |
| `JWT_COOKIE_NAME` | `kdp_token` | — | Optional |
| `UPLOAD_MAX_MB` | `10` | — | Optional |
| `LOG_LEVEL` | `info` | — | Optional (`error/warn/info/debug`) |
| `AI_PROVIDER` | `none` | — | `openai` / `anthropic` / `none` |
| `AI_API_KEY` | (only if AI enabled) | — | **Secret** |
| `AI_MODEL` | (only if AI enabled) | — | |
| `AI_API_BASE_URL` | (optional) | — | OpenAI-compatible endpoint |
| `AI_ENABLED` | `true` | — | Optional; gates the AI adapter |
| `AI_TIMEOUT_MS` | `30000` | — | Optional; LLM request timeout in ms |
| `AMAZON_ADS_CLIENT_ID` / `AMAZON_ADS_CLIENT_SECRET` / `AMAZON_ADS_REFRESH_TOKEN` / `AMAZON_ADS_PROFILE_ID` / `AMAZON_ADS_REGION` | (only after Amazon Ads API approval) | — | **Secrets**; until set, Ads data comes from CSV/XLSX imports |
| `GOOGLE_TRENDS_ENABLED` | `false` | — | Optional |
| `REDDIT_ENABLED` / `REDDIT_USER_AGENT` | `true` / `KDP-Intelligence/1.0` | — | Optional |
| `VITE_API_URL` | — | `https://<render-service>.onrender.com/api/v1` | **The only client variable** — it is public by design |

Rules:

- **Secrets live only on the server.** `VITE_API_URL` is the only variable
  the frontend reads (`client/src/lib/api.js`); anything starting `VITE_`
  is bundled into the shipped JavaScript and is visible to anyone, so
  never put a secret, token, or password in a `VITE_` variable or in
  `client/.env`.
- **`.env` is NEVER committed.** The repo `.gitignore` already excludes
  `.env` and `.env.local`. Copy from the `.env.example` files
  (`server/.env.example`, `client/.env.example`, root `.env.example` —
  placeholders only) and fill in real values locally or in the hosting
  dashboard. If a real secret ever lands in git history, rotate it
  immediately (section 6) — deleting the file from a later commit does
  not remove it from history.
- Amazon KDP / Ads sync credentials for a workspace are stored
  per-workspace in the `Integration` collection, not in env vars.

## 5. First-run verification checklist

Run these in order after both deploys. If a step fails, stop and fix it
before moving on — do not skip ahead.

1. **Backend health:** `GET https://<render-service>.onrender.com/health`
   → `200 { "status": "ok", "service": "kdp-intelligence-server" }`.
   (Render free instances sleep when idle — the first request can take
   ~30–60 s to wake the service; that is normal.)
2. **Frontend loads:** open the Vercel URL; the login page renders with
   no console errors.
3. **Register the first user:** register with name/email/password. This
   creates the user, a workspace, and an owner membership. Log out and
   log back in to confirm the session cookie works.
4. **Import a CSV:** *Imports* → upload a KDP royalty/sales CSV
   (kind `sales` or `royalties`). The import job should finish with
   `importedRows > 0` and no unexpected errors; check *Imports → History*.
5. **Dashboard check:** the dashboard shows units, revenue, royalties,
   and (if ads data was imported) ACOS/ROAS — not the "no data" state.
6. **Spot-check the API:** while logged in, `GET /api/v1/sales/summary`
   returns the imported totals.
7. **AI (optional):** only if LLM prose is wanted, set `AI_PROVIDER` +
   `AI_API_KEY` on Render and redeploy — the deterministic analyst works
   without them.
8. **Amazon Ads API (optional):** requires separate Amazon registration/
   approval; until credentials are set the adapter reports Not Connected
   and Ads data comes from CSV/XLSX report imports.

## 6. Rollback & rotating secrets

- **Rollback a bad deploy:** in Render (*Deploys* → pick the last good
  deploy → *Rollback*) or Vercel (*Deployments* → previous deployment →
  *Promote to Production*). Both are one-click and do not touch the
  database. Re-deploying the previous git commit works the same way.
- **Database is never rolled back automatically.** A bad data import is
  fixed by re-importing (imports dedupe on the unique indexes — a
  re-imported row is counted as skipped, not duplicated) or by deleting
  the bad `ImportJob` / records from Atlas.
- **Rotate a leaked secret:** generate a new value, update it in the
  Render dashboard (and, for `JWT_SECRET`, note that **all users are
  logged out** — existing cookies stop validating), redeploy, and verify
  login works again. For `MONGODB_URI`, change the database user's
  password in Atlas (*Database Access*) and update the connection string
  in Render. Never reuse a leaked secret.
- **Atlas backups:** M0 (free) has no automated backups — export data
  manually (`mongodump` / Atlas UI → *Export*) before any risky
  operation.

## 7. Backups & security notes

- CORS allows only `CLIENT_URL`; cookies are HTTP-only, `secure` in
  production, `sameSite` set by the app (`server/src/middleware/auth.js`).
- Rate limits: general API, stricter auth/upload limits (see
  `server/src/middleware/rateLimit.js`).
- Keep `JWT_SECRET` long and random (≥ 32 chars); rotate if leaked.
- The API never leaks stack traces or secrets in error bodies.
