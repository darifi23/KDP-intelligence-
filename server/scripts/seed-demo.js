#!/usr/bin/env node
/**
 * DEMO DATA SEED — KDP Intelligence.
 *
 * ⚠️  THIS SCRIPT CREATES FAKE DEMO DATA. IT IS NOT REAL DATA.  ⚠️
 * Every record it creates is named/labelled "DEMO" so demo data can never
 * be mistaken for real sales, royalties or ad spend. NEVER run it against
 * a production database, and NEVER mix its output with a real workspace:
 * it creates its OWN demo user + workspace (`demo-workspace`) and puts
 * everything inside that workspace only.
 *
 * Usage:
 *   DEMO_SEED=true node server/scripts/seed-demo.js
 *
 *   DEMO_SEED=true DEMO_SEED_FORCE=true node server/scripts/seed-demo.js
 *     → delete the previous demo workspace first, then re-seed.
 *
 * Safety gates (all must pass):
 *   1. DEMO_SEED=true must be set (otherwise the script refuses to run).
 *   2. NODE_ENV must NOT be "production" (refuses immediately).
 *   3. MONGODB_URI must be set (read from server/.env via dotenv).
 *
 * Demo login (demo only — change or delete before any real use):
 *   email:    demo@kdp-intelligence.demo
 *   password: $DEMO_SEED_PASSWORD or "demo-password-123"
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const DEMO_EMAIL = 'demo@kdp-intelligence.demo';
const DEMO_WORKSPACE_SLUG = 'demo-workspace';

function fail(message) {
  console.error(`\n❌ DEMO SEED REFUSED: ${message}\n`);
  process.exit(1);
}

if (process.env.DEMO_SEED !== 'true') {
  fail('DEMO_SEED=true is required. This script only runs when you explicitly opt in to demo data.');
}
if (process.env.NODE_ENV === 'production') {
  fail('NODE_ENV=production. Demo seeding is forbidden in production.');
}
if (!process.env.MONGODB_URI) {
  fail('MONGODB_URI is not set. Copy server/.env.example to server/.env and set it first.');
}

const {
  User,
  Workspace,
  Membership,
  Book,
  SalesRecord,
  RoyaltyRecord,
  KenpRecord,
  Campaign,
  KeywordTarget,
  SearchTerm,
  AdDailyMetric,
  ExchangeRate,
  Notification,
  AiInsight,
} = await import('../src/models/index.js');

const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD ?? 'demo-password-123';
const FORCE = process.env.DEMO_SEED_FORCE === 'true';

console.log('==============================================================');
console.log('  ⚠️  DEMO DATA SEED — KDP Intelligence');
console.log('  Everything created by this script is FAKE DEMO DATA.');
console.log('  Demo workspace: demo-workspace (all demo records live here).');
console.log('==============================================================');

await mongoose.connect(process.env.MONGODB_URI);

try {
  const existing = await Workspace.findOne({ slug: DEMO_WORKSPACE_SLUG });
  if (existing && !FORCE) {
    console.log(`\nDemo workspace "${DEMO_WORKSPACE_SLUG}" already exists — nothing seeded.`);
    console.log('Run with DEMO_SEED_FORCE=true to delete it and re-seed.\n');
    process.exit(0);
  }
  if (existing && FORCE) {
    console.log('\nDEMO_SEED_FORCE=true — deleting previous demo workspace and its data…');
    const wsId = existing._id;
    await Promise.all([
      Book.deleteMany({ workspaceId: wsId }),
      SalesRecord.deleteMany({ workspaceId: wsId }),
      RoyaltyRecord.deleteMany({ workspaceId: wsId }),
      KenpRecord.deleteMany({ workspaceId: wsId }),
      Campaign.deleteMany({ workspaceId: wsId }),
      KeywordTarget.deleteMany({ workspaceId: wsId }),
      SearchTerm.deleteMany({ workspaceId: wsId }),
      AdDailyMetric.deleteMany({ workspaceId: wsId }),
      Notification.deleteMany({ workspaceId: wsId }),
      AiInsight.deleteMany({ workspaceId: wsId }),
      Membership.deleteMany({ workspaceId: wsId }),
    ]);
    await Workspace.deleteOne({ _id: wsId });
  }

  // --- Demo user + workspace ---------------------------------------------
  let user = await User.findOne({ email: DEMO_EMAIL });
  if (!user) {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    user = await User.create({ name: 'DEMO User', email: DEMO_EMAIL, passwordHash, role: 'user' });
    console.log(`Created demo user ${DEMO_EMAIL}`);
  } else {
    console.log(`Demo user ${DEMO_EMAIL} already exists — reusing it`);
  }
  const workspace = await Workspace.create({
    name: 'DEMO — KDP Intelligence Demo',
    slug: DEMO_WORKSPACE_SLUG,
    ownerId: user._id,
    plan: 'pro',
    defaultCurrency: 'USD',
    defaultMarketplace: 'amazon.com',
    settings: { isDemo: true },
  });
  await Membership.create({ workspaceId: workspace._id, userId: user._id, role: 'owner' });
  const wsId = workspace._id;

  // --- Demo books ----------------------------------------------------------
  const bookDefs = [
    { title: 'DEMO — The Enchanted Coloring Book', asin: 'DEMO000001', format: 'paperback', price: 9.99, royaltyRate: 0.6 },
    { title: 'DEMO — Daily Planner 2026', asin: 'DEMO000002', format: 'paperback', price: 12.99, royaltyRate: 0.6 },
    { title: 'DEMO — Whispers of the Atlas (Sample Novel)', asin: 'DEMO000003', format: 'ebook', price: 4.99, royaltyRate: 0.7 },
  ];
  const books = [];
  for (const def of bookDefs) {
    books.push(await Book.create({
      workspaceId: wsId, title: def.title, author: 'DEMO Author', asin: def.asin,
      format: def.format, language: 'en', marketplace: 'amazon.com', status: 'Published',
      price: def.price, currency: 'USD', royaltyRate: def.royaltyRate,
      categories: ['DEMO'], keywords: ['demo'],
    }));
  }
  console.log(`Created ${books.length} demo books`);

  // --- Demo sales / royalties / KENP (last 14 days, 2 marketplaces) -------
  const days = [...Array(14)].map((_, i) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - (13 - i));
    return d.toISOString().slice(0, 10);
  });
  const marketplaces = ['amazon.com', 'amazon.co.uk'];
  // Deterministic pseudo-random so re-seeds are stable.
  const pseudo = (seed) => {
    const x = Math.sin(seed * 999.7) * 10000;
    return x - Math.floor(x);
  };
  let seed = 1;
  const salesOps = [];
  const royaltyOps = [];
  const kenpOps = [];
  for (const date of days) {
    for (const marketplace of marketplaces) {
      for (const book of books) {
        const units = Math.floor(pseudo(seed++) * 6); // 0-5 units/day
        if (units === 0) continue;
        const royaltyPerUnit = Number(book.price) * book.royaltyRate * 0.6;
        const royalty = +(units * royaltyPerUnit).toFixed(2);
        salesOps.push({
          updateOne: {
            filter: { workspaceId: wsId, asin: book.asin, marketplace, date: new Date(date), type: 'sale' },
            update: { $setOnInsert: { workspaceId: wsId, bookId: book._id, asin: book.asin, marketplace, date: new Date(date), type: 'sale', format: book.format, units, royalty, currency: 'USD', source: 'csv-import' } },
            upsert: true,
          },
        });
        royaltyOps.push({
          updateOne: {
            filter: { workspaceId: wsId, asin: book.asin, marketplace, date: new Date(date), status: 'estimated' },
            update: { $setOnInsert: { workspaceId: wsId, bookId: book._id, asin: book.asin, marketplace, periodStart: new Date(date), periodEnd: new Date(date), date: new Date(date), units, royalty, currency: 'USD', status: 'estimated', source: 'csv-import' } },
            upsert: true,
          },
        });
        if (book.format === 'ebook') {
          const pages = Math.floor(pseudo(seed++) * 400);
          kenpOps.push({
            updateOne: {
              filter: { workspaceId: wsId, asin: book.asin, marketplace, date: new Date(date) },
              update: { $setOnInsert: { workspaceId: wsId, bookId: book._id, asin: book.asin, marketplace, date: new Date(date), kenpPages: pages, currency: 'USD', source: 'csv-import' } },
              upsert: true,
            },
          });
        }
      }
    }
  }
  if (salesOps.length) await SalesRecord.bulkWrite(salesOps, { ordered: false });
  if (royaltyOps.length) await RoyaltyRecord.bulkWrite(royaltyOps, { ordered: false });
  if (kenpOps.length) await KenpRecord.bulkWrite(kenpOps, { ordered: false });
  console.log(`Created ${salesOps.length} demo sales records, ${royaltyOps.length} royalty records, ${kenpOps.length} KENP records`);

  // --- Demo campaigns + ads -----------------------------------------------
  const campaignDefs = [
    { name: 'DEMO — Coloring Book Auto', type: 'sponsored-products', targetingType: 'auto' },
    { name: 'DEMO — Planner Manual Keywords', type: 'sponsored-products', targetingType: 'manual' },
  ];
  const campaigns = [];
  for (const def of campaignDefs) {
    campaigns.push(await Campaign.create({
      workspaceId: wsId, name: def.name, marketplace: 'amazon.com',
      type: def.type, targetingType: def.targetingType, status: 'enabled', dailyBudget: 5, currency: 'USD',
    }));
  }
  const keywordTexts = ['demo coloring book', 'demo daily planner', 'demo journal'];
  const keywordTargets = [];
  for (const text of keywordTexts) {
    keywordTargets.push(await KeywordTarget.create({
      workspaceId: wsId, campaignId: campaigns[1]._id, text, matchType: 'exact', status: 'enabled', bid: 0.5, currency: 'USD',
    }));
  }
  const metricOps = [];
  const searchTerms = [];
  for (const date of days) {
    for (const [ci, campaign] of campaigns.entries()) {
      const impressions = 200 + Math.floor(pseudo(seed++) * 800);
      const clicks = Math.floor(impressions * (0.01 + pseudo(seed++) * 0.03));
      const spend = +(clicks * (0.3 + pseudo(seed++) * 0.4)).toFixed(2);
      const orders = clicks > 20 ? Math.floor(pseudo(seed++) * 3) : 0;
      const sales = +(orders * 9.99).toFixed(2);
      metricOps.push({
        updateOne: {
          filter: { workspaceId: wsId, campaignId: campaign._id, date: new Date(date) },
          update: { $setOnInsert: { workspaceId: wsId, campaignId: campaign._id, date: new Date(date), marketplace: 'amazon.com', impressions, clicks, spend, sales, orders, currency: 'USD' } },
          upsert: true,
        },
      });
      if (ci === 1 && clicks > 0) {
        searchTerms.push({
          workspaceId: wsId, campaignId: campaign._id, term: keywordTexts[ci % keywordTexts.length],
          date: new Date(date), marketplace: 'amazon.com',
          impressions: Math.floor(impressions / 2), clicks: Math.floor(clicks / 2),
          spend: +(spend / 2).toFixed(2), sales, orders, currency: 'USD',
        });
      }
    }
  }
  if (metricOps.length) await AdDailyMetric.bulkWrite(metricOps, { ordered: false });
  if (searchTerms.length) await SearchTerm.insertMany(searchTerms);
  console.log(`Created ${campaigns.length} demo campaigns, ${keywordTargets.length} demo keywords, ${metricOps.length} demo ad metrics, ${searchTerms.length} demo search terms`);

  // --- Demo FX rates (clearly fake, plausible values) ----------------------
  for (const date of days.slice(-7)) {
    await ExchangeRate.updateOne(
      { fromCurrency: 'USD', toCurrency: 'MAD', date: new Date(date) },
      { $setOnInsert: { fromCurrency: 'USD', toCurrency: 'MAD', date: new Date(date), rate: 10.05, source: 'demo-seed' } },
      { upsert: true },
    );
  }
  console.log('Created 7 demo USD→MAD exchange rates (rate 10.05, source demo-seed)');

  // --- Demo notification + insight -----------------------------------------
  await Notification.create({
    workspaceId: wsId, userId: user._id, type: 'system',
    title: 'DEMO — Welcome to KDP Intelligence',
    message: 'This is a DEMO workspace with fake data. Explore the dashboard, then import your real KDP reports to replace it. Demo data is never mixed with real workspaces.',
    link: '/dashboard',
  });
  await AiInsight.create({
    workspaceId: wsId, type: 'recommendation',
    title: 'DEMO — Focus promotion on "DEMO — The Enchanted Coloring Book"',
    body: 'DEMO INSIGHT — generated from fake demo data. This book earns the most demo royalty in the demo period.',
    severity: 'info', status: 'unread',
    data: { demo: true },
    model: 'rule-based (demo)',
  });

  console.log('\n==============================================================');
  console.log('  ✅ DEMO SEED COMPLETE — all data is FAKE and labelled DEMO.');
  console.log(`  Workspace: DEMO — KDP Intelligence Demo (${DEMO_WORKSPACE_SLUG})`);
  console.log(`  Login: ${DEMO_EMAIL} / ${process.env.DEMO_SEED_PASSWORD ? '(from DEMO_SEED_PASSWORD)' : 'demo-password-123'}`);
  console.log('  To remove: delete the demo workspace, or re-run with');
  console.log('  DEMO_SEED_FORCE=true (deletes + re-seeds).');
  console.log('==============================================================\n');
} finally {
  await mongoose.disconnect();
}
