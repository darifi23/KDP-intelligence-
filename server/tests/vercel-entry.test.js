// Vercel serverless entry tests — verifies server/api/index.js reuses the
// real Express app without app.listen() or bootAutomation(), and that the
// MongoDB connection is reused when warm. Runs against mongodb-memory-server
// (same pattern as db.test.js, including the dbPath quirk: /tmp here is a
// 512 MiB tmpfs and MongoDB refuses index creation below 512 MiB free).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kdp-vercel-test-unused';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-32-chars';

let mongod;
let dbPath;
let server;
let base;
let handler;
let stripFunctionPrefix;
let ensureDb;

beforeAll(async () => {
  dbPath = fs.mkdtempSync(path.join(os.homedir(), '.kdp-mongo-test-'));
  mongod = await MongoMemoryServer.create({ instance: { dbPath } });
  await mongoose.connect(mongod.getUri());

  const entry = await import('../api/index.js');
  handler = entry.default;
  stripFunctionPrefix = entry.stripFunctionPrefix;
  ensureDb = entry.ensureDb;

  // Wrap the serverless handler in a plain HTTP server, exactly as Vercel
  // would invoke it per request. No app.listen() is called by the handler.
  server = http.createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
}, 60000);

afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(() => resolve()));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  if (dbPath) fs.rmSync(dbPath, { recursive: true, force: true });
});

describe('Vercel serverless entry (api/index.js)', () => {
  it('exports a handler function and the URL helper', () => {
    expect(typeof handler).toBe('function');
    expect(typeof stripFunctionPrefix).toBe('function');
    expect(typeof ensureDb).toBe('function');
  });

  it('strips the /api/index function prefix, leaves real paths alone', () => {
    expect(stripFunctionPrefix('/api/index')).toBe('/');
    expect(stripFunctionPrefix('/api/index/health')).toBe('/health');
    expect(stripFunctionPrefix('/api/index/api/v1/books')).toBe('/api/v1/books');
    expect(stripFunctionPrefix('/api/index?x=1')).toBe('/?x=1');
    expect(stripFunctionPrefix('/health')).toBe('/health');
    expect(stripFunctionPrefix('/api/v1/books')).toBe('/api/v1/books');
    expect(stripFunctionPrefix('/')).toBe('/');
    expect(stripFunctionPrefix('')).toBe('/');
  });

  it('reuses the warm MongoDB connection instead of reconnecting', async () => {
    const conn = await ensureDb();
    expect(conn.readyState).toBe(1);
    expect(mongoose.connection.readyState).toBe(1);
  });

  it('serves /health through the handler (rewritten path)', async () => {
    const res = await fetch(`${base}/api/index/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  it('serves /health through the handler (original path)', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  it('serves the real API routes (unauthenticated dashboard -> 401)', async () => {
    const res = await fetch(`${base}/api/v1/dashboard/overview`);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe('NO_TOKEN');
  });

  it('never starts the scheduler in serverless', async () => {
    // bootAutomation must not be imported or called by the entry point.
    // Strip comments first, so explanatory comments cannot trip the check.
    const raw = fs.readFileSync(new URL('../api/index.js', import.meta.url), 'utf8');
    const src = raw.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(src).not.toMatch(/import[^;]*bootAutomation/);
    expect(src).not.toMatch(/bootAutomation\s*\(/);
    expect(src).not.toMatch(/app\.listen\s*\(/);
  });
});
