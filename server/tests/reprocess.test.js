// Reprocess regression tests — DB-backed (mongodb-memory-server).
// Covers the Phase 6 RawRecord flow: an import stores its verbatim rows,
// and POST /imports/:id/reprocess (service reprocessImport) re-runs
// normalization/dedupe from them without re-uploading the file.
// Regression: pipeline.reprocess() used to throw unless the store had a
// loadRawRecords() method, which the Mongoose store never implemented —
// every reprocess failed with a 500 even though the rows were passed in.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kdp-reprocess-test-unused';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-32-chars';

let mongod;
let dbPath;
let Workspace;
let SalesRecord;
let RawRecord;
let createImport;
let reprocessImport;

const SALES_CSV = `Date,ASIN,Title,Marketplace,Units Sold,Royalty,Format,List Price
2026-12-05,B0ABC123456,Demo Coloring Book,amazon.com,9,12.50,paperback,9.99
2026-12-06,B0ABC123456,Demo Coloring Book,amazon.com,5,6.90,paperback,9.99`;

async function makeWorkspace() {
  return Workspace.create({
    name: 'Reprocess WS',
    slug: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ownerId: new mongoose.Types.ObjectId(),
  });
}

beforeAll(async () => {
  // Same /tmp-quirk workaround as db.test.js: MongoDB needs >= 512 MiB
  // free on the dbpath filesystem; /tmp here is a 512 MiB tmpfs.
  dbPath = fs.mkdtempSync(path.join(os.homedir(), '.kdp-mongo-test-'));
  mongod = await MongoMemoryServer.create({ instance: { dbPath } });
  await mongoose.connect(mongod.getUri());

  const models = await import('../src/models/index.js');
  Workspace = models.Workspace;
  SalesRecord = models.SalesRecord;
  RawRecord = models.RawRecord;
  ({ createImport, reprocessImport } = await import('../src/services/importService.js'));

  await Promise.all([SalesRecord.syncIndexes(), RawRecord.syncIndexes()]);
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  fs.rmSync(dbPath, { recursive: true, force: true });
}, 60000);

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

describe('reprocessImport — RawRecord round-trip', () => {
  it('stores raw rows on import and reprocesses them without re-upload', async () => {
    const ws = await makeWorkspace();
    const userId = new mongoose.Types.ObjectId();
    const result = await createImport({
      file: Buffer.from(SALES_CSV),
      fileName: 'sales.csv',
      userId,
      workspaceId: ws._id,
    });
    expect(result.status).toBe('completed');
    expect(result.insertedCount).toBe(2);
    expect(result.importJobId).toBeTruthy();

    const stored = await RawRecord.countDocuments({ importJobId: result.importJobId });
    expect(stored).toBe(2);

    const re = await reprocessImport(result.importJobId, ws._id);
    expect(re.status).toBe('completed');
    expect(re.rawRows).toBe(2);
    // Rows already exist (unique-index upserts) — nothing new is inserted,
    // and nothing is silently overwritten.
    expect(re.insertedCount).toBe(0);
    expect(re.skippedCount).toBeGreaterThan(0);
    expect(await SalesRecord.countDocuments({ workspaceId: ws._id })).toBe(2);
  });

  it('throws a clear error when no raw rows were stored for the job', async () => {
    const ws = await makeWorkspace();
    await expect(reprocessImport(new mongoose.Types.ObjectId(), ws._id))
      .rejects.toThrow(/No stored raw records/);
  });
});
