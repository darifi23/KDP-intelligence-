// QA AUDIT tests — realistic end-to-end scenarios run against the REAL
// Express app + mongodb-memory-server (no mocks of app code).
// Each test asserts the CORRECT behaviour from the product spec; tests that
// fail on the pre-audit code are the audit findings (see docs/AUDIT_REPORT.md).
// Env must be set BEFORE any app module is imported, same as api-smoke.test.js.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kdp-audit-test-unused';
process.env.JWT_SECRET = 'audit-test-secret-that-is-long-enough-123456';
process.env.CLIENT_URL = 'http://localhost:5173';

let mongod;
let dbPath;
let base;
let server;
let SalesRecord;
let RoyaltyRecord;
let AdDailyMetric;
let ExchangeRate;

const j = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

async function registerUser(name, email) {
  const r = await fetch(`${base}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'password123', workspaceName: `${name} WS` }),
  });
  const o = await j(r);
  expect(r.status).toBe(201);
  return { cookie: r.headers.get('set-cookie')?.split(';')[0] || '', user: o.body.data.user };
}

async function upload(cookie, kind, fileName, text, type = 'text/csv') {
  const f = new FormData();
  f.append('file', new Blob([text], { type }), fileName);
  const r = await fetch(`${base}/api/v1/imports/upload?kind=${kind}`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: f,
  });
  return j(r);
}

// Realistic KDP sales report: Gross Revenue column present and DIFFERENT
// from listPrice x units (returns/discounts), so a recompute-from-price
// implementation is exposed.
const SALES_CSV = `Date,ASIN,Title,Marketplace,Units Sold,Royalty,Gross Revenue,Format,List Price,Currency
2026-11-05,B0AAA111111,Cozy Mystery Coloring Book,amazon.com,10,14.20,84.91,paperback,9.99,USD
2026-11-06,B0AAA111111,Cozy Mystery Coloring Book,amazon.com,4,5.68,39.96,paperback,9.99,USD
2026-11-06,B0BBB222222,Zen Puzzle Book,amazon.com,3,4.20,14.97,ebook,4.99,USD`;

const ROYALTY_CSV = `Date,ASIN,Title,Marketplace,Units Sold,Royalty,Currency
2026-11-01,B0AAA111111,Cozy Mystery Coloring Book,amazon.com,14,19.88,USD`;

const KENP_CSV = `Date,ASIN,Title,Marketplace,KENP Read,Currency
2026-11-05,B0AAA111111,Cozy Mystery Coloring Book,amazon.com,1250,USD
2026-11-06,B0AAA111111,Cozy Mystery Coloring Book,amazon.com,800,USD`;

const EXPENSE_CSV = `Date,Category,Description,Amount,Currency
2026-11-05,cover,Cover design for Cozy Mystery,45.00,USD
2026-11-06,tools,Canva subscription,12.99,USD`;

// Same campaign, same day, TWO marketplaces — must stay two facts.
const ADS_MULTI_MP_CSV = `Date,Campaign Name,Campaign ID,Marketplace,Impressions,Clicks,Spend,Sales,Orders,Currency
2026-11-05,Cozy Launch,CMP9,amazon.com,1000,50,25.00,60.00,6,USD
2026-11-05,Cozy Launch,CMP9,amazon.co.uk,500,20,10.00,22.00,2,GBP`;

beforeAll(async () => {
  dbPath = fs.mkdtempSync(path.join(os.homedir(), '.kdp-mongo-audit-'));
  mongod = await MongoMemoryServer.create({ instance: { dbPath } });
  await mongoose.connect(mongod.getUri());
  const models = await import('../src/models/index.js');
  SalesRecord = models.SalesRecord;
  RoyaltyRecord = models.RoyaltyRecord;
  AdDailyMetric = models.AdDailyMetric;
  ExchangeRate = models.ExchangeRate;
  await Promise.all([
    SalesRecord.syncIndexes(),
    RoyaltyRecord.syncIndexes(),
    AdDailyMetric.syncIndexes(),
  ]);
  const { createApp } = await import('../src/app.js');
  const app = createApp();
  server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
}, 120000);

afterAll(async () => {
  await new Promise((resolve) => server.close(() => resolve()));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  if (dbPath) fs.rmSync(dbPath, { recursive: true, force: true });
});

describe('AUDIT: realistic imports', () => {
  let cookieA;
  let cookieB;

  it('registers two isolated users', async () => {
    ({ cookie: cookieA } = await registerUser('Auditor A', 'audit-a@kdp.local'));
    ({ cookie: cookieB } = await registerUser('Auditor B', 'audit-b@kdp.local'));
    expect(cookieA).toContain('kdp_token');
  });

  it('imports a KDP sales CSV and uses the report Gross Revenue column', async () => {
    const o = await upload(cookieA, 'sales', 'sales-nov.csv', SALES_CSV);
    expect(o.status).toBe(202);
    expect(o.body.data.status).toBe('completed');
    expect(o.body.data.insertedCount).toBe(3);
    const r = await fetch(`${base}/api/v1/sales/summary?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const s = await j(r);
    expect(s.body.data.units).toBe(17);
    // 84.91 + 39.96 + 14.97 = 139.84 (listPrice x units would be 174.83)
    expect(s.body.data.revenue).toBeCloseTo(139.84, 2);
  });

  it('imports the same sales CSV again without double-counting', async () => {
    const o = await upload(cookieA, 'sales', 'sales-nov.csv', SALES_CSV);
    expect(o.status).toBe(202);
    expect(o.body.data.insertedCount).toBe(0);
    const r = await fetch(`${base}/api/v1/sales/summary?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const s = await j(r);
    expect(s.body.data.units).toBe(17);
    expect(s.body.data.revenue).toBeCloseTo(139.84, 2);
  });

  it('imports KDP royalty + KENP + expense reports', async () => {
    const roy = await upload(cookieA, 'royalties', 'royalty-nov.csv', ROYALTY_CSV);
    expect(roy.status).toBe(202);
    expect(roy.body.data.insertedCount).toBe(1);
    const kenp = await upload(cookieA, 'kenp', 'kenp-nov.csv', KENP_CSV);
    expect(kenp.body.data.insertedCount).toBe(2);
    const exp = await upload(cookieA, 'expenses', 'expenses-nov.csv', EXPENSE_CSV);
    expect(exp.body.data.insertedCount).toBe(2);
    const r = await fetch(`${base}/api/v1/finance/overview?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const f = await j(r);
    // Royalty report (19.88) supersedes the B0AAA111111 sales royalties
    // for the month; B0BBB222222 (4.20) has no royalty report, so it still
    // counts as an estimate: 19.88 + 4.20 = 24.08.
    expect(f.body.data.totalRoyalties).toBeCloseTo(24.08, 2);
    expect(f.body.data.otherExpenses).toBeCloseTo(57.99, 2);
  });

  it('does not create a second royalty row when re-importing after status change', async () => {
    // A royalty row whose status was later marked finalized must not be
    // duplicated by a re-import of the same report.
    await RoyaltyRecord.updateMany({}, { $set: { status: 'finalized' } });
    const o = await upload(cookieA, 'royalties', 'royalty-nov.csv', ROYALTY_CSV);
    expect(o.status).toBe(202);
    expect(o.body.data.insertedCount).toBe(0);
    const count = await RoyaltyRecord.countDocuments({});
    expect(count).toBe(1);
    const r = await fetch(`${base}/api/v1/finance/overview?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const f = await j(r);
    expect(f.body.data.finalizedRoyalties).toBeCloseTo(19.88, 2);
    // Total = 19.88 finalized + 4.20 estimated (B0BBB222222, no royalty report).
    expect(f.body.data.totalRoyalties).toBeCloseTo(24.08, 2);
  });

  it('keeps Ads metrics separate per marketplace for the same campaign/day', async () => {
    const o = await upload(cookieA, 'advertising', 'ads-nov.csv', ADS_MULTI_MP_CSV);
    expect(o.status).toBe(202);
    expect(o.body.data.insertedCount).toBe(2);
    const rows = await AdDailyMetric.find({}).lean();
    expect(rows.length).toBe(2);
    const markets = rows.map((x) => x.marketplace).sort();
    expect(markets).toEqual(['amazon.co.uk', 'amazon.com']);
    const r = await fetch(`${base}/api/v1/advertising/metrics?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const m = await j(r);
    expect(m.body.data.totals.spend).toBeCloseTo(35, 2);
    expect(m.body.data.totals.sales).toBeCloseTo(82, 2);
    expect(m.body.data.totals.acos).toBeCloseTo(42.68, 2);
    expect(m.body.data.totals.roas).toBeCloseTo(2.34, 2);
  });

  it('imports an XLSX sales report', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sales');
    ws.addRow(['Date', 'ASIN', 'Title', 'Marketplace', 'Units Sold', 'Royalty', 'Gross Revenue', 'Format', 'List Price', 'Currency']);
    ws.addRow(['2026-11-07', 'B0CCC333333', 'Space Puzzle Book', 'amazon.com', 2, 3.10, 9.98, 'paperback', 4.99, 'USD']);
    const buf = await wb.xlsx.writeBuffer();
    const f = new FormData();
    f.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'sales.xlsx');
    const r = await fetch(`${base}/api/v1/imports/upload?kind=sales`, { method: 'POST', headers: { Cookie: cookieA }, body: f });
    const o = await j(r);
    expect(o.status).toBe(202);
    expect(o.body.data.status).toBe('completed');
    expect(o.body.data.insertedCount).toBe(1);
  });

  it('rejects a garbage file with a validation error, not a crash', async () => {
    const o = await upload(cookieA, 'sales', 'garbage.csv', 'not,a,real,report\n1,2,3,4\n');
    expect([400, 422, 202]).toContain(o.status);
    if (o.status === 202) {
      expect(o.body.data.status).not.toBe('completed');
    } else {
      expect(o.body.success).toBe(false);
    }
  });

  it('keeps workspaces isolated: user B sees none of user A data', async () => {
    const r = await fetch(`${base}/api/v1/dashboard/overview?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieB } });
    const o = await j(r);
    expect(o.body.data.units).toBe(0);
    expect(o.body.data.hasData).toBe(false);
    const book = await SalesRecord.findOne({}).lean();
    const rb = await fetch(`${base}/api/v1/books/${book.bookId}`, { headers: { Cookie: cookieB } });
    expect(rb.status).toBe(404);
  });

  it('dashboard overview separates estimated vs finalized and never adds Ads sales to royalties', async () => {
    const r = await fetch(`${base}/api/v1/dashboard/overview?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const o = await j(r);
    const d = o.body.data;
    expect(d.units).toBe(19); // 17 sales + 2 xlsx
    // Royalty report (19.88 finalized) supersedes the B0AAA111111 sales
    // royalties for the month; B0BBB222222 (4.20) and the XLSX row (3.10)
    // have no royalty report, so they still count as estimates.
    expect(d.totalRoyalties).toBeCloseTo(27.18, 2);
    expect(d.finalizedRoyalties).toBeCloseTo(19.88, 2);
    expect(d.advertising.sales).toBeCloseTo(82, 2); // attributed sales stay in advertising
    expect(d.advertising.acos).toBeCloseTo(42.68, 2);
    expect(d.advertising.roas).toBeCloseTo(2.34, 2);
    // Net profit = finalized royalties - ad spend - other expenses
    expect(d.netProfit).toBeCloseTo(19.88 - 35 - 57.99, 2);
  });

  it('monthly P&L net profit uses finalized royalties only', async () => {
    const r = await fetch(`${base}/api/v1/finance/pnl?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const o = await j(r);
    const nov = o.body.data.find((m) => m.month === '2026-11');
    expect(nov).toBeDefined();
    // Finalized royalties 19.88 - ad spend 35 - other expenses 57.99
    expect(nov.netProfit).toBeCloseTo(19.88 - 35 - 57.99, 2);
  });

  it('performance series net profit includes other expenses', async () => {
    const r = await fetch(`${base}/api/v1/dashboard/performance?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const o = await j(r);
    const total = o.body.data.series.reduce((a, x) => a + (x.netProfit ?? 0), 0);
    // Sum over days of (royalty - adSpend - otherExpenses) must equal the
    // overview net profit for the same period.
    const ov = await fetch(`${base}/api/v1/dashboard/overview?startDate=2026-11-01&endDate=2026-11-30`, { headers: { Cookie: cookieA } });
    const od = (await j(ov)).body.data;
    expect(total).toBeCloseTo(od.netProfit, 2);
  });

  it('reports mixed currencies and converts to the requested currency from stored rates', async () => {
    // GBP royalty row for a second marketplace, plus a stored GBP->USD rate.
    const gbp = await upload(cookieA, 'royalties', 'royalty-gbp.csv',
      `Date,ASIN,Title,Marketplace,Units Sold,Royalty,Currency\n2026-11-01,B0DDD444444,Cozy Mystery Coloring Book,amazon.co.uk,5,10.00,GBP\n`);
    expect(gbp.body.data.insertedCount).toBe(1);
    await ExchangeRate.create({ fromCurrency: 'GBP', toCurrency: 'USD', date: new Date('2026-11-01T00:00:00.000Z'), rate: 1.25, source: 'audit-test' });
    const r = await fetch(`${base}/api/v1/dashboard/overview?startDate=2026-11-01&endDate=2026-11-30&currency=USD`, { headers: { Cookie: cookieA } });
    const o = await j(r);
    expect(o.body.data.currencies).toEqual(expect.arrayContaining(['USD', 'GBP']));
    expect(o.body.data.mixedCurrency).toBe(true);
    // GBP 10.00 * 1.25 = 12.50 USD; total royalties = 19.88 USD finalized
    // + 12.50 USD (GBP, estimated) + 3.10 USD sales-estimated (XLSX row)
    // + 4.20 USD sales-estimated (B0BBB222222, no royalty report).
    expect(o.body.data.totalRoyalties).toBeCloseTo(39.68, 2);
    // The GBP row is estimated, so finalized royalties stay 19.88 USD.
    expect(o.body.data.finalizedRoyalties).toBeCloseTo(19.88, 2);
    expect(o.body.data.conversion?.to).toBe('USD');
    expect(o.body.data.conversion?.applied).toBe(true);
  });

  it('rejects wrong-password login and invalid tokens with 401 JSON', async () => {
    const bad = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'audit-a@kdp.local', password: 'wrongpassword' }),
    });
    expect(bad.status).toBe(401);
    const badBody = await bad.json();
    expect(badBody.success).toBe(false);
    const noAuth = await fetch(`${base}/api/v1/dashboard/overview`, { headers: { Authorization: 'Bearer bogus.token.here' } });
    expect(noAuth.status).toBe(401);
    expect((await noAuth.json()).error.code).toBe('INVALID_TOKEN');
  });

  it('password reset flow issues a usable single-use token', async () => {
    const fp = await fetch(`${base}/api/v1/auth/forgot-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'audit-a@kdp.local' }),
    });
    const fpo = await j(fp);
    expect(fp.status).toBe(200);
    const token = fpo.body.data.devResetUrl.split('token=')[1];
    expect(token).toBeTruthy();
    const rp = await fetch(`${base}/api/v1/auth/reset-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword: 'newpassword123' }),
    });
    expect(rp.status).toBe(200);
    // Token is single-use: a second attempt must fail.
    const rp2 = await fetch(`${base}/api/v1/auth/reset-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword: 'anotherpass123' }),
    });
    expect(rp2.status).toBe(400);
    // New password works.
    const lg = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'audit-a@kdp.local', password: 'newpassword123' }),
    });
    expect(lg.status).toBe(200);
  });

  it('serves real notifications from the API (bell is no longer static)', async () => {
    const lg = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'audit-a@kdp.local', password: 'newpassword123' }),
    });
    const cookie = lg.headers.get('set-cookie')?.split(';')[0] || '';
    // Seed one notification directly (the daily-digest job creates them
    // the same way) and verify the API returns it with an unread count.
    const { Notification } = await import('../src/models/index.js');
    const me = await fetch(`${base}/api/v1/auth/me`, { headers: { Cookie: cookie } });
    const meBody = await j(me);
    const wsId = meBody.body.data.workspaces[0].id;
    await Notification.create({
      workspaceId: wsId, type: 'import', title: 'Import finished',
      message: 'Sales report imported: 3 rows.', link: '/imports',
    });
    const r = await fetch(`${base}/api/v1/notifications`, { headers: { Cookie: cookie } });
    const o = await j(r);
    expect(r.status).toBe(200);
    expect(o.body.meta.unread).toBe(1);
    expect(o.body.data[0].title).toBe('Import finished');
    const readAll = await fetch(`${base}/api/v1/notifications/read-all`, { method: 'POST', headers: { Cookie: cookie } });
    expect(readAll.status).toBe(200);
    const r2 = await fetch(`${base}/api/v1/notifications`, { headers: { Cookie: cookie } });
    expect((await j(r2)).body.meta.unread).toBe(0);
  });
});
