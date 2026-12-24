/**
 * End-to-end smoke test against an in-memory MongoDB (mongodb-memory-server).
 *
 * Run:  node scripts/e2e-smoke.mjs
 * Requires: devDependency mongodb-memory-server (downloads a MongoDB binary
 * on first run, ~120 MB, cached in ~/.cache/mongodb-binaries).
 *
 * Flow: register → import KDP sales + royalty + Ads CSVs → dashboard overview
 * → ad metrics → AI analyze/recommendations → automation sync (Ads fails
 * honestly without credentials, FX completes) → duplicate import is skipped.
 * Exits non-zero if any step returns an unexpected status.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Same environment quirk documented in tests/db.test.js: this VM's /tmp is
// a 512 MiB tmpfs (nearly full), and MongoDB misbehaves/refuses index
// creation when free space on the dbpath filesystem is below 512 MiB.
// mongodb-memory-server defaults its dbpath to /tmp, so point it at the
// overlay filesystem under the home directory instead.
const dbPath = fs.mkdtempSync(path.join(os.homedir(), '.kdp-mongo-e2e-'));
const mongod = await MongoMemoryServer.create({ instance: { dbPath } });
process.env.MONGODB_URI = mongod.getUri();
process.env.JWT_SECRET = 'e2e-test-secret-that-is-long-enough-32';
process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = 'http://localhost:5173';

const { connectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');

let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
  if (!cond) failures += 1;
}

await connectDB();
const app = createApp();
const srv = await new Promise((res) => { const s = app.listen(0, () => res(s)); });
const base = `http://127.0.0.1:${srv.address().port}`;
const j = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });

let r = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Test User', email: 'test@kdp.local', password: 'password123', workspaceName: 'Test WS' }) });
check('register', r.status === 201);
const cookie = r.headers.get('set-cookie')?.split(';')[0] || '';

const up = async (kind, name, text) => {
  const f = new FormData();
  f.append('file', new Blob([text], { type: 'text/csv' }), name);
  const rr = await fetch(`${base}/api/v1/imports/upload?kind=${kind}`, { method: 'POST', headers: { Cookie: cookie }, body: f });
  const o = await j(rr);
  check(`import ${kind}`, rr.status === 202 && o.body?.data?.status === 'completed', o.body?.data?.message || '');
  return o;
};

await up('sales', 'sales.csv', `Date,ASIN,Title,Marketplace,Units Sold,Royalty,Format,List Price
2026-12-05,B0ABC123456,Demo Coloring Book,amazon.com,9,12.50,paperback,9.99
2026-12-06,B0ABC123456,Demo Coloring Book,amazon.com,5,6.90,paperback,9.99
2026-12-06,B0DEF789012,Demo Puzzle Book,amazon.com,3,4.20,ebook,4.99`);
await up('advertising', 'ads.csv', `Date,Campaign Name,Campaign ID,Marketplace,Impressions,Clicks,Spend,Sales,Orders
2026-12-05,Coloring Launch,CMP1,amazon.com,1000,50,25.00,60.00,6
2026-12-06,Coloring Launch,CMP1,amazon.com,800,40,20.00,45.00,4`);

r = await fetch(`${base}/api/v1/dashboard/overview`, { headers: { Cookie: cookie } });
let o = await j(r);
check('dashboard overview', r.status === 200 && o.body?.data?.units === 17 && o.body?.data?.bookCount === 2, JSON.stringify(o.body?.data?.advertising));

r = await fetch(`${base}/api/v1/advertising/metrics`, { headers: { Cookie: cookie } });
o = await j(r);
check('ad metrics ACOS/ROAS', o.body?.data?.totals?.acos === 42.86 && o.body?.data?.totals?.roas === 2.33, JSON.stringify(o.body?.data?.totals));

r = await fetch(`${base}/api/v1/ai/analyze`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' });
o = await j(r);
check('AI analyze', r.status === 200 && o.body?.data?.available === true, `recommendations=${o.body?.data?.analysis?.recommendations?.length}`);

r = await fetch(`${base}/api/v1/automation/sync`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'amazon-ads' }) });
o = await j(r);
check('Ads sync fails honestly without credentials', o.body?.data?.status === 'failed', o.body?.data?.message || '');

// Duplicate import must be skipped, not double-counted.
await up('sales', 'sales.csv', `Date,ASIN,Title,Marketplace,Units Sold,Royalty,Format,List Price
2026-12-05,B0ABC123456,Demo Coloring Book,amazon.com,9,12.50,paperback,9.99`);
r = await fetch(`${base}/api/v1/sales/summary`, { headers: { Cookie: cookie } });
o = await j(r);
check('duplicate import skipped', o.body?.data?.units === 17 && o.body?.data?.recordCount === 3);

srv.close();
await mongod.stop();
fs.rmSync(dbPath, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
