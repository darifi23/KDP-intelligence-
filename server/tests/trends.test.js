import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { scoreOpportunity, growthFromInterest, WEIGHTS } from '../src/ai/opportunityScorer.js';
import Trend from '../src/models/Trend.js';
import KeywordDailyMetric from '../src/models/KeywordDailyMetric.js';
import { normalizeDailyMetric, dailyMetricFilter } from '../src/services/keywordsService.js';
import { GoogleTrendsAdapter } from '../src/integrations/googleTrendsAdapter.js';
import { RedditAdapter } from '../src/integrations/redditAdapter.js';
import { NotConfiguredError } from '../src/integrations/baseAdapter.js';

const wsId = new mongoose.Types.ObjectId();

describe('opportunity scorer — explained 0-100 breakdown', () => {
  it('scores a full input and explains every component', () => {
    const r = scoreOpportunity({ term: 'cozy mystery', demand: 85, growth: 70, competition: 30, commercialRelevance: 90, seasonality: 50 });
    expect(r.score).toBeCloseTo(85 * 0.3 + 70 * 0.25 + 70 * 0.2 + 90 * 0.15 + 50 * 0.1, 1); // 75.5 → grade 'strong' (>= 75)
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(r.breakdown).toHaveLength(5);
    for (const c of r.breakdown) {
      expect(c.weight).toBe(WEIGHTS[c.key]);
      expect(c.contribution).toBeCloseTo(c.value * c.weight, 2);
      expect(c.explanation).toMatch(/\d/); // explanation cites the numbers
    }
    expect(r.missing).toEqual([]);
    expect(r.explanation).toContain(`${r.score}/100`);
    expect(r.grade).toBe('strong');
  });

  it('excludes missing components and says so (re-normalized weights)', () => {
    const r = scoreOpportunity({ term: 'obscure niche', demand: 60 });
    expect(r.score).toBe(60); // only demand present: 60*0.3 / 0.3
    expect(r.missing).toEqual(expect.arrayContaining(['growth', 'competitionInverse', 'commercialRelevance', 'seasonality']));
    expect(r.explanation).toMatch(/missing:/);
    expect(r.breakdown.find((c) => c.key === 'growth').contribution).toBeNull();
  });

  it('returns DATA INSUFFICIENT with a null score when nothing is supplied', () => {
    const r = scoreOpportunity({ term: 'no data' });
    expect(r.score).toBeNull();
    expect(r.grade).toBe('insufficient-data');
    expect(r.explanation).toMatch(/DATA INSUFFICIENT/);
  });

  it('growthFromInterest maps flat/doubled/vanished interest to 50/100/0', () => {
    expect(growthFromInterest(50, 50)).toBe(50);
    expect(growthFromInterest(100, 50)).toBe(100);
    expect(growthFromInterest(0, 50)).toBe(0);
    expect(growthFromInterest(50, 0)).toBeNull();
  });
});

describe('Trend model — expanded master-prompt fields', () => {
  it('requires workspaceId and a topic (name)', async () => {
    const empty = new Trend({});
    const err = await empty.validate().catch((e) => e);
    expect(err.errors.workspaceId).toBeDefined();
    expect(err.errors.name).toBeDefined();
  });

  it('accepts the full field set and mirrors topic<->name and score<->aiOpportunityScore', async () => {
    const t = new Trend({
      workspaceId: wsId,
      topic: 'amish romance',
      description: 'Sweet Amish romance novels',
      country: 'us',
      category: 'Romance',
      source: 'google-trends',
      sourceUrl: 'https://trends.google.com/trends/explore',
      collectionDate: new Date('2026-12-01'),
      historicalInterest: [{ date: new Date('2026-11-01'), value: 40 }, { date: new Date('2026-12-01'), value: 65 }],
      growthRate: 62.5,
      direction: 'rising',
      seasonality: 'evergreen',
      publishingRelevance: 80,
      competitionIndicators: { topBooks: 12 },
      aiOpportunityScore: 72,
      scoreExplanation: 'Demand 80×30% + growth 70×25% …',
    });
    await t.validate();
    expect(t.name).toBe('amish romance'); // mirrored from topic
    expect(t.topic).toBe('amish romance');
    expect(t.country).toBe('US'); // uppercased
    expect(t.score).toBe(72); // mirrored from aiOpportunityScore
    expect(t.historicalInterest).toHaveLength(2);
  });

  it('rejects an invalid direction enum value', async () => {
    const t = new Trend({ workspaceId: wsId, name: 'x', direction: 'exploding' });
    const err = await t.validate().catch((e) => e);
    expect(err.errors.direction).toBeDefined();
    expect(err.errors.direction.kind).toBe('enum');
  });

  it('rejects an out-of-range aiOpportunityScore', async () => {
    const t = new Trend({ workspaceId: wsId, name: 'x', aiOpportunityScore: 101 });
    const err = await t.validate().catch((e) => e);
    expect(err.errors.aiOpportunityScore).toBeDefined();
  });

  it('mirrors score into aiOpportunityScore when only score is set', async () => {
    const t = new Trend({ workspaceId: wsId, name: 'x', score: 55 });
    await t.validate();
    expect(t.aiOpportunityScore).toBe(55);
  });
});

describe('KeywordDailyMetric — validation and upsert/dedupe key', () => {
  it('requires workspaceId, keyword and date', async () => {
    const err = await new KeywordDailyMetric({}).validate().catch((e) => e);
    expect(err.errors.workspaceId).toBeDefined();
    expect(err.errors.keyword).toBeDefined();
    expect(err.errors.date).toBeDefined();
  });

  it('rejects an invalid competition enum value', async () => {
    const m = new KeywordDailyMetric({ workspaceId: wsId, keyword: 'cozy mystery', date: new Date(), competition: 'brutal' });
    const err = await m.validate().catch((e) => e);
    expect(err.errors.competition.kind).toBe('enum');
  });

  it('normalizeDailyMetric lowercases, trims and truncates to UTC midnight', () => {
    const norm = normalizeDailyMetric({ keyword: '  Cozy Mystery ', marketplace: 'amazon.com', date: '2026-12-07T15:30:00Z' });
    expect(norm).toEqual({ keyword: 'cozy mystery', marketplace: 'amazon.com', date: new Date('2026-12-07T00:00:00.000Z') });
  });

  it('same keyword + marketplace + calendar day always maps to the same key (dedupe)', () => {
    const a = dailyMetricFilter(wsId, { keyword: 'Cozy Mystery', date: '2026-12-07T08:00:00Z' });
    const b = dailyMetricFilter(wsId, { keyword: 'cozy mystery', date: '2026-12-07T23:59:59Z' });
    expect(a).toEqual(b);
    const c = dailyMetricFilter(wsId, { keyword: 'cozy mystery', date: '2026-12-08T00:00:00Z' });
    expect(c.date).not.toEqual(a.date);
  });

  it('normalizeDailyMetric rejects an empty keyword and an invalid date', () => {
    expect(() => normalizeDailyMetric({ keyword: '   ' })).toThrow(/keyword is required/);
    expect(() => normalizeDailyMetric({ keyword: 'x', date: 'not-a-date' })).toThrow(/date is invalid/);
  });
});

describe('adapters — honest status, never fabricated data', () => {
  const savedEnv = { ...process.env };
  beforeEach(() => { vi.restoreAllMocks(); });
  afterEach(() => {
    process.env = { ...savedEnv };
    vi.unstubAllGlobals();
  });

  it('Google Trends: not-configured without GOOGLE_TRENDS_ENABLED', async () => {
    delete process.env.GOOGLE_TRENDS_ENABLED;
    const status = await new GoogleTrendsAdapter().getStatus();
    expect(status.status).toBe('not-configured');
    expect(status.connected).toBe(false);
    expect(status.importAvailable).toBe(true);
  });

  it('Google Trends: fetch throws NotConfiguredError when disabled', async () => {
    delete process.env.GOOGLE_TRENDS_ENABLED;
    await expect(new GoogleTrendsAdapter().fetchInterestOverTime('cozy mystery'))
      .rejects.toBeInstanceOf(NotConfiguredError);
  });

  it('Google Trends: enabled + mocked fetch returns parsed points, no invented rows', async () => {
    process.env.GOOGLE_TRENDS_ENABLED = 'true';
    const exploreBody = `)]}'\n${JSON.stringify({ widgets: [{ id: 'TIMESERIES', token: 'TOK123' }] })}`;
    const csvBody = 'Week,cozy mystery: (Worldwide)\n2026-11-30,42\n2026-12-07,58\nnot-a-date,xx\n';
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => exploreBody })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => csvBody }));
    const r = await new GoogleTrendsAdapter().fetchInterestOverTime('cozy mystery', { geo: 'US' });
    expect(r.term).toBe('cozy mystery');
    expect(r.points).toEqual([
      { date: new Date('2026-11-30T00:00:00.000Z'), value: 42 },
      { date: new Date('2026-12-07T00:00:00.000Z'), value: 58 },
    ]);
    expect(fetch).toHaveBeenCalledTimes(2); // one explore + one CSV fetch
  });

  it('Google Trends: a 429 from the explore endpoint is an honest retryable error', async () => {
    process.env.GOOGLE_TRENDS_ENABLED = 'true';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429, text: async () => '' }));
    const err = await new GoogleTrendsAdapter().fetchInterestOverTime('x').catch((e) => e);
    expect(err.code).toBe('SYNC_FAILED');
    expect(err.retryable).toBe(true);
    expect(err.message).toMatch(/429/);
  });

  it('Google Trends parseInterestCsv skips unparsable rows instead of guessing', () => {
    const adapter = new GoogleTrendsAdapter();
    expect(adapter.parseInterestCsv('Week,term: (Worldwide)\n2026-12-07,58\ngarbage\n2026-12-08,not-a-number\n')).toEqual([
      { date: new Date('2026-12-07T00:00:00.000Z'), value: 58 },
    ]);
    expect(adapter.parseInterestCsv('')).toEqual([]);
  });

  it('Reddit: not-configured when REDDIT_ENABLED=false, and search refuses', async () => {
    process.env.REDDIT_ENABLED = 'false';
    const status = await new RedditAdapter().getStatus();
    expect(status.status).toBe('not-configured');
    expect(status.connected).toBe(false);
    await expect(new RedditAdapter().searchSubreddit('selfpublish', 'cozy mystery'))
      .rejects.toThrow(/disabled/);
  });

  it('Reddit: mocked fetch maps real posts, never invents them', async () => {
    process.env.REDDIT_ENABLED = 'true';
    const payload = { data: { children: [
      { data: { id: 'abc', title: 'How to price a cozy mystery?', permalink: '/r/selfpublish/comments/abc/x/', score: 42, num_comments: 7, created_utc: 1765000000, subreddit: 'selfpublish', author: 'reader1', selftext: 'hello' } },
    ] } };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload }));
    const posts = await new RedditAdapter().searchSubreddit('selfpublish', 'cozy mystery');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ id: 'abc', score: 42, comments: 7, subreddit: 'selfpublish' });
    expect(posts[0].url).toBe('https://www.reddit.com/r/selfpublish/comments/abc/x/');
  });
});
