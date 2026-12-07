// DB-backed tests — run against a single shared mongodb-memory-server
// instance (binary already cached; no network needed). Covers the real
// service functions (salesService, dashboardService, authService) and the
// real dedupe utils / unique indexes — no HTTP, no invented APIs.
//
// Env must be set BEFORE any app module is imported (env.js validates at
// import time), so app modules are loaded with dynamic imports in beforeAll,
// the same pattern as api-smoke.test.js.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kdp-db-test-unused';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-32-chars';

let mongod;
let dbPath;
// NOTE (environment quirk, not an app bug): this VM's /tmp is a 512 MiB
// tmpfs, and MongoDB refuses index creation when free space on the dbpath
// filesystem is below 512 MiB (524288000 bytes). mongodb-memory-server
// defaults its dbpath to /tmp, so model indexes (incl. the unique dedupe
// indexes) were silently never created and duplicate inserts succeeded.
// Pointing dbPath at the overlay filesystem (7.5 GB free here) fixes it.
// On Atlas / a normal disk this does not apply.
let SalesRecord;
let RoyaltyRecord;
let AdDailyMetric;
let User;
let Workspace;
let Membership;
let salesSummary;
let listSales;
let overview;
let register;
let login;
let aggregateAdMetrics;
let acos;
let roas;
let dedupeRows;
let findDuplicates;
let fromDecimal128;

async function makeWorkspace(name) {
  const ws = await Workspace.create({ name, slug: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ownerId: new mongoose.Types.ObjectId() });
  return ws;
}

beforeAll(async () => {
  dbPath = fs.mkdtempSync(path.join(os.homedir(), '.kdp-mongo-test-'));
  mongod = await MongoMemoryServer.create({ instance: { dbPath } });
  await mongoose.connect(mongod.getUri());

  const models = await import('../src/models/index.js');
  SalesRecord = models.SalesRecord;
  RoyaltyRecord = models.RoyaltyRecord;
  AdDailyMetric = models.AdDailyMetric;
  User = models.User;
  Workspace = models.Workspace;
  Membership = models.Membership;

  ({ salesSummary, listSales } = await import('../src/services/salesService.js'));
  ({ overview } = await import('../src/services/dashboardService.js'));
  ({ register, login } = await import('../src/services/authService.js'));
  ({ aggregateAdMetrics, acos, roas } = await import('../src/utils/analytics.js'));
  ({ dedupeRows, findDuplicates } = await import('../src/utils/importValidation.js'));
  ({ fromDecimal128 } = await import('../src/utils/money.js'));

  // Make index creation deterministic: Mongoose builds indexes in the
  // background and never surfaces a failure (e.g. the low-disk case above),
  // so await them explicitly — the dedupe tests depend on the unique
  // indexes actually existing.
  await Promise.all([
    SalesRecord.syncIndexes(),
    RoyaltyRecord.syncIndexes(),
    AdDailyMetric.syncIndexes(),
  ]);
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
  if (dbPath) fs.rmSync(dbPath, { recursive: true, force: true });
});

beforeEach(async () => {
  await Promise.all([
    SalesRecord.deleteMany({}),
    RoyaltyRecord.deleteMany({}),
    AdDailyMetric.deleteMany({}),
    User.deleteMany({}),
    Workspace.deleteMany({}),
    Membership.deleteMany({}),
  ]);
});

describe('sales / royalty totals (salesService + dashboardService, DB-backed)', () => {
  it('salesSummary totals units, revenue and royalties from stored rows', async () => {
    const ws = await makeWorkspace('Totals WS');
    const d1 = new Date('2026-01-05');
    const d2 = new Date('2026-01-06');
    await SalesRecord.create([
      { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', date: d1, type: 'sale', format: 'ebook', units: 10, grossRevenue: 35, royalty: 24.5 },
      { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', date: d2, type: 'sale', format: 'paperback', units: 4, grossRevenue: 60, royalty: 12 },
      { workspaceId: ws._id, asin: 'B002', marketplace: 'amazon.com', date: d1, type: 'sale', format: 'ebook', units: 2, grossRevenue: 7, royalty: 4.9 },
    ]);
    await RoyaltyRecord.create([
      { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', periodStart: d1, periodEnd: d2, date: d2, units: 14, royalty: 36.5, status: 'estimated' },
      { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', periodStart: d1, periodEnd: d2, date: d1, units: 10, royalty: 24.5, status: 'finalized' },
    ]);

    const s = await salesSummary(ws._id);
    expect(s.units).toBe(16);
    expect(s.revenue).toBe(102);
    // Royalty double-counting rule (server/src/utils/royaltyTotals.js):
    // RoyaltyRecords exist for B001/amazon.com/2026-01, so the B001
    // SalesRecord royalties (24.5 + 12) are superseded and NOT added again.
    // royaltyTotal = RoyaltyRecords (36.5 + 24.5) + uncovered B002 sales royalty (4.9).
    expect(s.royaltyTotal).toBe(65.9);
    expect(s.salesEstimatedRoyalties).toBe(4.9);
    expect(s.salesSupersededRoyalties).toBe(36.5);
    expect(s.estimatedRoyalties).toBe(36.5);
    expect(s.finalizedRoyalties).toBe(24.5);
    expect(s.byMarketplace['amazon.com'].units).toBe(16);
    expect(s.byMarketplace['amazon.com'].revenue).toBe(102);
  });

  it('sales royalty counts as an estimate when no RoyaltyRecord covers the month', async () => {
    const ws = await makeWorkspace('Sales Only WS');
    const d = new Date('2026-02-05');
    await SalesRecord.create([
      { workspaceId: ws._id, asin: 'B009', marketplace: 'amazon.com', date: d, type: 'sale', format: 'ebook', units: 5, grossRevenue: 17.5, royalty: 12.25 },
    ]);
    const s = await salesSummary(ws._id);
    expect(s.royaltyTotal).toBe(12.25);
    expect(s.salesEstimatedRoyalties).toBe(12.25);
    expect(s.salesSupersededRoyalties).toBe(0);
    expect(s.estimatedRoyalties).toBe(0);
    expect(s.finalizedRoyalties).toBe(0);
  });

  it('dashboard overview derives totals, finalized royalties and net profit', async () => {
    const ws = await makeWorkspace('Overview WS');
    const d = new Date('2026-01-05');
    await SalesRecord.create([
      { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale', format: 'ebook', units: 10, grossRevenue: 35, royalty: 24.5 },
    ]);
    await RoyaltyRecord.create([
      { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', periodStart: d, periodEnd: d, date: d, units: 10, royalty: 24.5, status: 'finalized' },
    ]);
    await AdDailyMetric.create([
      { workspaceId: ws._id, date: d, marketplace: 'amazon.com', impressions: 1000, clicks: 10, spend: 5, sales: 20, orders: 2 },
    ]);

    const o = await overview(ws._id);
    expect(o.units).toBe(10);
    expect(o.revenue).toBe(35);
    expect(o.finalizedRoyalties).toBe(24.5);
    // Double-counting rule: the finalized RoyaltyRecord for B001/2026-01
    // supersedes the same-month SalesRecord royalty (24.5), so the total
    // is 24.5, not 49.
    expect(o.totalRoyalties).toBe(24.5);
    expect(o.advertising.spend).toBe(5);
    expect(o.advertising.acos).toBe(25);
    expect(o.advertising.roas).toBe(4);
    // netProfit = finalizedRoyalties - adSpend - otherExpenses = 24.5 - 5 - 0
    expect(o.netProfit).toBe(19.5);
    expect(o.hasData).toBe(true);
  });

  it('overview reports hasData false and zero totals for an empty workspace', async () => {
    const ws = await makeWorkspace('Empty WS');
    const o = await overview(ws._id);
    expect(o.units).toBe(0);
    expect(o.revenue).toBe(0);
    expect(o.netProfit).toBe(0);
    expect(o.hasData).toBe(false);
  });
});

describe('ACOS / ROAS from DB-stored ad metrics', () => {
  it('aggregates AdDailyMetric rows read back from MongoDB', async () => {
    const ws = await makeWorkspace('Ads WS');
    const d = new Date('2026-01-05');
    await AdDailyMetric.create([
      { workspaceId: ws._id, date: d, marketplace: 'amazon.com', impressions: 1000, clicks: 10, spend: 5, sales: 20, orders: 2 },
      { workspaceId: ws._id, date: new Date('2026-01-06'), marketplace: 'amazon.com', impressions: 1000, clicks: 10, spend: 5, sales: 20, orders: 2 },
    ]);
    // Same conversion the dashboard service does: Decimal128 -> number.
    const rows = await AdDailyMetric.find({ workspaceId: ws._id }).lean();
    const agg = aggregateAdMetrics(rows.map((r) => ({
      impressions: r.impressions ?? 0,
      clicks: r.clicks ?? 0,
      spend: fromDecimal128(r.spend) ?? 0,
      sales: fromDecimal128(r.sales) ?? 0,
      orders: r.orders ?? 0,
    })));
    expect(agg.impressions).toBe(2000);
    expect(agg.clicks).toBe(20);
    expect(agg.spend).toBe(10);
    expect(agg.sales).toBe(40);
    expect(acos(agg.spend, agg.sales)).toBe(25);
    expect(roas(agg.sales, agg.spend)).toBe(4);
    expect(agg.acos).toBe(25);
    expect(agg.roas).toBe(4);
    expect(agg.ctr).toBe(1);
  });

  it('ACOS/ROAS are null-safe when stored sales or spend are zero', async () => {
    const ws = await makeWorkspace('Zero Ads WS');
    const d = new Date('2026-01-05');
    await AdDailyMetric.create([
      { workspaceId: ws._id, date: d, marketplace: 'amazon.com', impressions: 500, clicks: 5, spend: 3, sales: 0, orders: 0 },
    ]);
    const rows = await AdDailyMetric.find({ workspaceId: ws._id }).lean();
    const agg = aggregateAdMetrics(rows.map((r) => ({
      impressions: r.impressions ?? 0,
      clicks: r.clicks ?? 0,
      spend: fromDecimal128(r.spend) ?? 0,
      sales: fromDecimal128(r.sales) ?? 0,
      orders: r.orders ?? 0,
    })));
    expect(agg.acos).toBeNull(); // spend / zero sales
    expect(agg.roas).toBe(0); // zero sales / spend
    expect(agg.ctr).toBe(1);
  });
});

describe('import dedupe', () => {
  it('dedupeRows drops the second copy of the same dedupe key (in-batch)', () => {
    const rows = [
      { date: '2026-01-01', asin: 'B001', marketplace: 'amazon.com', type: 'sale' },
      { date: '2026-01-01', asin: 'B001', marketplace: 'amazon.com', type: 'sale' },
      { date: '2026-01-02', asin: 'B001', marketplace: 'amazon.com', type: 'sale' },
    ];
    expect(findDuplicates(rows)).toHaveLength(1);
    expect(dedupeRows(rows)).toHaveLength(2);
  });

  it('upserting the same dedupe key twice leaves one SalesRecord (DB guard)', async () => {
    const ws = await makeWorkspace('Dedupe WS');
    const d = new Date('2026-01-01');
    // Mirrors the import pipeline's store: upsert with $setOnInsert against
    // the unique index (workspaceId, asin, marketplace, date, type).
    const filter = { workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale' };
    const first = await SalesRecord.updateOne(filter, { $setOnInsert: { ...filter, units: 10, grossRevenue: 35 } }, { upsert: true });
    const second = await SalesRecord.updateOne(filter, { $setOnInsert: { ...filter, units: 99, grossRevenue: 999 } }, { upsert: true });
    expect(first.upsertedCount).toBe(1);
    expect(second.upsertedCount).toBe(0);
    expect(second.matchedCount).toBe(1);
    const rows = await SalesRecord.find({ workspaceId: ws._id });
    expect(rows).toHaveLength(1);
    // The existing record is never overwritten by the duplicate.
    expect(rows[0].units).toBe(10);
    expect(fromDecimal128(rows[0].grossRevenue)).toBe(35);
  });

  it('a direct duplicate insert is rejected by the unique index', async () => {
    const ws = await makeWorkspace('Dedupe Guard WS');
    const d = new Date('2026-01-01');
    await SalesRecord.create({ workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale', units: 1 });
    await expect(
      SalesRecord.create({ workspaceId: ws._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale', units: 1 }),
    ).rejects.toThrow(/duplicate key/i);
    expect(await SalesRecord.countDocuments({ workspaceId: ws._id })).toBe(1);
  });
});

describe('workspace isolation', () => {
  it('salesSummary / listSales for workspace B never see workspace A rows', async () => {
    const wsA = await makeWorkspace('Isolation A');
    const wsB = await makeWorkspace('Isolation B');
    const d = new Date('2026-01-05');
    await SalesRecord.create([
      { workspaceId: wsA._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale', units: 10, grossRevenue: 35 },
      { workspaceId: wsB._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale', units: 3, grossRevenue: 10.5 },
    ]);
    const sA = await salesSummary(wsA._id);
    const sB = await salesSummary(wsB._id);
    expect(sA.units).toBe(10);
    expect(sA.revenue).toBe(35);
    expect(sB.units).toBe(3);
    expect(sB.revenue).toBe(10.5);

    const listB = await listSales(wsB._id);
    expect(listB.items).toHaveLength(1);
    expect(String(listB.items[0].workspaceId)).toBe(String(wsB._id));
    expect(await SalesRecord.countDocuments({ workspaceId: wsB._id })).toBe(1);
  });

  it('dashboard overview for one workspace ignores the other workspace', async () => {
    const wsA = await makeWorkspace('Overview A');
    const wsB = await makeWorkspace('Overview B');
    const d = new Date('2026-01-05');
    await SalesRecord.create([
      { workspaceId: wsA._id, asin: 'B001', marketplace: 'amazon.com', date: d, type: 'sale', units: 10, grossRevenue: 35 },
    ]);
    const oB = await overview(wsB._id);
    expect(oB.units).toBe(0);
    expect(oB.revenue).toBe(0);
    expect(oB.hasData).toBe(false);
  });
});

describe('auth — register / login (authService, DB-backed)', () => {
  it('register stores a bcrypt hash, never the plaintext password', async () => {
    const { user, workspace, token } = await register({
      name: 'Test User',
      email: 'test@example.com',
      password: 'correct-horse-battery-staple',
      workspaceName: 'Test Workspace',
    });
    expect(user.email).toBe('test@example.com');
    expect(workspace.name).toBe('Test Workspace');
    expect(typeof token).toBe('string');

    const stored = await User.findOne({ email: 'test@example.com' }).select('+passwordHash').lean();
    expect(stored).not.toBeNull();
    expect(stored.passwordHash).toBeTruthy();
    expect(stored.passwordHash).not.toBe('correct-horse-battery-staple');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/); // bcrypt hash format
    // Default user fields must never expose the hash.
    const plain = await User.findOne({ email: 'test@example.com' }).lean();
    expect(plain.passwordHash).toBeUndefined();
    // Membership was created for the new workspace.
    const membership = await Membership.findOne({ userId: stored._id, workspaceId: workspace.id });
    expect(membership?.role).toBe('owner');
  });

  it('login succeeds with the right password and fails with the wrong one', async () => {
    await register({ name: 'Login User', email: 'login@example.com', password: 's3cret-password' });
    const ok = await login({ email: 'login@example.com', password: 's3cret-password' });
    expect(ok.user.email).toBe('login@example.com');
    expect(typeof ok.token).toBe('string');
    expect(ok.workspaceId).toBeTruthy();

    await expect(login({ email: 'login@example.com', password: 'wrong-password' }))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    await expect(login({ email: 'nobody@example.com', password: 's3cret-password' }))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
  });

  it('register rejects a duplicate email', async () => {
    await register({ name: 'Dup User', email: 'dup@example.com', password: 'password-123' });
    await expect(register({ name: 'Dup User', email: 'dup@example.com', password: 'password-123' }))
      .rejects.toMatchObject({ status: 409, code: 'EMAIL_TAKEN' });
  });
});
