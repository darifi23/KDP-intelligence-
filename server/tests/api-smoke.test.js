// API smoke test — no database needed. Verifies the Express app builds,
// the health endpoint answers, protected routes reject unauthenticated
// requests, and validation rejects bad input.
import { describe, it, expect, beforeAll } from 'vitest';

process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kdp-smoke-test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-32-chars';
process.env.NODE_ENV = 'test';

let base;
let server;

beforeAll(async () => {
  const { createApp } = await import('../src/app.js');
  const app = createApp();
  server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
  return () => new Promise((resolve) => server.close(() => resolve()));
});

describe('API smoke (no DB)', () => {
  it('answers /health', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  it('rejects unauthenticated dashboard access with 401', async () => {
    const res = await fetch(`${base}/api/v1/dashboard/overview`);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('NO_TOKEN');
  });

  it('rejects an invalid login payload with 400 validation error', async () => {
    const res = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'x' }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 404 for unknown API routes', async () => {
    const res = await fetch(`${base}/api/v1/nope`);
    expect(res.status).toBe(404);
  });
});
