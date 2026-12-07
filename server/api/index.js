// KDP Intelligence — Vercel Serverless entry point.
//
// This file is ONLY for deployments where `server/` is the Vercel project
// root (rootDirectory=server). Vercel turns every file under `api/` into a
// Serverless Function, so `server/api/index.js` becomes the single function
// that serves the whole Express app. `vercel.json` (next to this file)
// rewrites /api/v1/*, /health and / to it.
//
// It REUSES the existing Express app (src/app.js) — no routes are duplicated
// here. Differences from the long-running entry (src/index.js):
//   - No app.listen — Vercel invokes this exported handler per request.
//   - No bootAutomation — scheduled timers must never run in serverless
//     (each invocation is short-lived; on-demand sync via
//     POST /api/v1/automation/sync still works). bootAutomation is not even
//     imported here, so no Scheduler setInterval can start.
//   - MongoDB is connected lazily and cached: the first invocation in a warm
//     container connects, later invocations reuse mongoose's connection
//     (readyState 1 = connected, 2 = already connecting).
//
// The long-running entry (src/index.js, `npm start`) is unchanged and stays
// the entry point for Render / Railway / local development.

import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB } from '../src/config/db.js';
import logger from '../src/utils/logger.js';

// Cached Express app — built once per warm function container and reused
// across invocations. Built lazily on first request (not at import time)
// so importing this module never starts a server or touches the database.
let app = null;

/**
 * Ensure MongoDB is connected, reusing a warm connection when present.
 * - readyState 1 (connected): reuse, no-op.
 * - readyState 2 (connecting): wait for the in-flight connection.
 * - readyState 0 (disconnected) / 3 (disconnecting): (re)connect via the
 *   shared connectDB() helper (same URI/options as the long-running entry).
 *   Serverless functions cap at 10 s, so use a 5 s server-selection timeout
 *   here: a DB failure must surface as a 503 from ensureDb() instead of
 *   hanging until the function itself times out.
 */
export async function ensureDb() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (mongoose.connection.readyState === 2) {
    await mongoose.connection.asPromise();
    return mongoose.connection;
  }
  return connectDB(undefined, { serverSelectionTimeoutMS: 5000 });
}

/**
 * Vercel rewrites route requests to this function at /api/index, but the
 * Express app expects the original path (/api/v1/..., /health, /). When a
 * rewrite happens Vercel may hand the function req.url = '/api/index' (or
 * '/api/index/...'); strip that prefix so Express routing sees the real
 * path. When Vercel preserves the original URL this is a no-op.
 * Exported for unit tests.
 */
export function stripFunctionPrefix(url) {
  if (!url) return '/';
  if (url === '/api/index') return '/';
  if (url.startsWith('/api/index/')) return url.slice('/api/index'.length);
  if (url.startsWith('/api/index?')) return `/${url.slice('/api/index'.length)}`;
  return url;
}

/**
 * Vercel Serverless Function handler: (req, res) => Promise<void>.
 * Ensures the DB, builds the Express app once, normalises the URL, then
 * hands the request to Express. Never calls app.listen or bootAutomation.
 */
export default async function handler(req, res) {
  try {
    await ensureDb();
  } catch (err) {
    logger.error('[vercel] MongoDB connection failed', { message: err.message });
    return res.status(503).json({
      success: false,
      error: { message: 'Database unavailable — check MONGODB_URI in the Vercel dashboard', code: 'DB_UNAVAILABLE' },
    });
  }
  if (!app) app = createApp();
  req.url = stripFunctionPrefix(req.url);
  return app(req, res);
}
