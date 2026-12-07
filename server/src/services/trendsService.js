import Trend from '../models/Trend.js';
import TrendSnapshot from '../models/TrendSnapshot.js';
import { parsePagination, buildMeta } from '../utils/pagination.js';
import { ApiError } from '../utils/errors.js';
import { scoreOpportunity } from '../ai/opportunityScorer.js';
import { GoogleTrendsAdapter } from '../integrations/googleTrendsAdapter.js';
import { RedditAdapter } from '../integrations/redditAdapter.js';
import { recordKeywordDailyMetric } from './keywordsService.js';

export async function listTrends(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };
  if (query.status) filter.status = query.status;
  if (query.direction) filter.direction = query.direction;
  if (query.country) filter.country = String(query.country).toUpperCase();
  if (query.source) filter.source = query.source;
  if (query.marketplace) filter.marketplace = query.marketplace;
  if (query.search) filter.name = { $regex: query.search, $options: 'i' };
  const [items, total] = await Promise.all([
    Trend.find(filter).sort({ score: -1 }).skip(skip).limit(limit).lean(),
    Trend.countDocuments(filter),
  ]);
  return { items, meta: buildMeta({ page, limit, total }) };
}
export async function getTrend(workspaceId, id) {
  const trend = await Trend.findOne({ _id: id, workspaceId }).lean();
  if (!trend) throw ApiError.notFound('Trend not found');
  const snapshots = await TrendSnapshot.find({ trendId: id, workspaceId }).sort({ date: 1 }).limit(90).lean();
  return { ...trend, snapshots };
}
export async function opportunities(workspaceId, query = {}) {
  const limit = Math.min(20, Math.max(1, parseInt(query.limit, 10) || 10));
  const items = await Trend.find({ workspaceId, status: { $in: ['rising', 'opportunity'] } }).sort({ score: -1 }).limit(limit).lean();
  return { items, count: items.length, hasData: items.length > 0 };
}

/**
 * Store one fetched trend (Google Trends interest-over-time or a Reddit
 * demand signal) in the expanded Trend model + TrendSnapshot history.
 * Never invents a score: `aiOpportunityScore` is only set when the
 * opportunity scorer had real inputs; otherwise it stays null and
 * `scoreExplanation` says why. Historical interest points are appended
 * to `historicalInterest` (deduped by date) and written as snapshots.
 *
 * @param {object} data
 * @param {string} data.topic trend topic / term
 * @param {Array<{date: Date|string, value: number}>} [data.historicalInterest]
 * @param {object} [data.competitionIndicators]
 * @param {object} [data.scorerInput] { demand, growth, competition, commercialRelevance, seasonality }
 */
export async function storeFetchedTrend(workspaceId, data = {}) {
  const topic = String(data.topic || data.name || '').trim();
  if (!topic) throw ApiError.badRequest('topic is required');
  const country = data.country ? String(data.country).toUpperCase() : undefined;
  const source = data.source || 'google-trends';
  const collectionDate = data.collectionDate ? new Date(data.collectionDate) : new Date();

  const points = (data.historicalInterest || [])
    .filter((p) => p && p.date != null && Number.isFinite(Number(p.value)))
    .map((p) => ({ date: new Date(p.date), value: Math.max(0, Math.min(100, Number(p.value))) }))
    .sort((a, b) => a.date - b.date);

  // Direction + growth from the fetched series itself (first vs last point).
  let direction = data.direction;
  let growthRate = data.growthRate;
  if (points.length >= 2) {
    const first = points[0].value;
    const last = points[points.length - 1].value;
    if (growthRate == null && first > 0) growthRate = +(((last - first) / first) * 100).toFixed(1);
    if (!direction) direction = last > first ? 'rising' : last < first ? 'declining' : 'stable';
  }
  if (!direction) direction = 'stable';

  // Opportunity score only from real inputs, via the explained scorer.
  let aiOpportunityScore = null;
  let scoreExplanation = null;
  if (data.scorerInput) {
    const scored = scoreOpportunity({ term: topic, source, ...data.scorerInput });
    aiOpportunityScore = scored.score;
    scoreExplanation = scored.explanation;
  } else if (points.length > 0) {
    scoreExplanation = 'Score not computed: interest data alone is not enough — competition and commercial-relevance inputs are missing.';
  }

  const trend = await Trend.findOneAndUpdate(
    { workspaceId, name: topic, marketplace: data.marketplace || 'amazon.com' },
    {
      $setOnInsert: { workspaceId, name: topic, topic, source, marketplace: data.marketplace || 'amazon.com' },
      $set: {
        topic,
        ...(data.description ? { description: data.description } : {}),
        ...(country ? { country } : {}),
        ...(data.category ? { category: data.category } : {}),
        source,
        ...(data.sourceUrl ? { sourceUrl: data.sourceUrl } : {}),
        collectionDate,
        ...(growthRate != null ? { growthRate } : {}),
        direction,
        ...(data.seasonality ? { seasonality: data.seasonality } : {}),
        ...(data.publishingRelevance != null ? { publishingRelevance: data.publishingRelevance } : {}),
        ...(data.competitionIndicators ? { competitionIndicators: data.competitionIndicators } : {}),
        ...(aiOpportunityScore != null ? { aiOpportunityScore, score: aiOpportunityScore } : {}),
        ...(scoreExplanation ? { scoreExplanation } : {}),
        status: direction === 'rising' ? 'rising' : direction === 'declining' ? 'falling' : 'stable',
      },
    },
    { upsert: true, new: true, runValidators: true },
  );

  // Merge historical points into the trend doc (dedupe by date) and
  // write one TrendSnapshot per point (upsert — never rewrites history).
  let snapshotsWritten = 0;
  if (points.length > 0) {
    const existing = new Map((trend.historicalInterest || []).map((p) => [new Date(p.date).toISOString().slice(0, 10), p.value]));
    for (const p of points) existing.set(p.date.toISOString().slice(0, 10), p.value);
    trend.historicalInterest = [...existing.entries()]
      .map(([d, value]) => ({ date: new Date(d), value }))
      .sort((a, b) => a.date - b.date);
    await trend.save();
    for (const p of points) {
      const res = await TrendSnapshot.updateOne(
        { workspaceId, trendId: trend._id, date: p.date },
        { $setOnInsert: { workspaceId, trendId: trend._id, date: p.date, score: p.value } },
        { upsert: true },
      );
      if (res.upsertedCount > 0) snapshotsWritten += 1;
    }
    // Record the latest point as a daily keyword metric too.
    const latest = points[points.length - 1];
    await recordKeywordDailyMetric(workspaceId, {
      keyword: topic,
      marketplace: data.marketplace || 'amazon.com',
      date: latest.date,
      demandEstimate: latest.value,
      trendDirection: direction,
      source,
      confidence: 'low',
    });
  }

  return { trend: trend.toObject(), snapshotsWritten, pointsStored: points.length };
}

/**
 * Live sync from Google Trends for one term: one fetch (rate-limit
 * respectful), then persist via storeFetchedTrend. Throws the adapter's
 * honest error (not-configured / rate-limited / fetch failed) — never
 * returns fabricated trends.
 */
export async function syncGoogleTrend(workspaceId, { term, geo = 'US', timeframe = 'today 12-m' } = {}) {
  if (!term) throw ApiError.badRequest('term is required');
  const adapter = new GoogleTrendsAdapter();
  const fetched = await adapter.fetchInterestOverTime(term, { geo, timeframe });
  const rows = fetched.points || [];
  if (rows.length === 0) {
    return { term, geo, timeframe, hasData: false, message: 'Google Trends returned no interest-over-time rows for this term.', trend: null };
  }
  const stored = await storeFetchedTrend(workspaceId, {
    topic: term,
    country: geo,
    source: 'google-trends',
    sourceUrl: 'https://trends.google.com/trends/explore',
    historicalInterest: rows.map((r) => ({ date: r.date, value: r.value })),
  });
  return { term, geo, timeframe, hasData: true, ...stored };
}

/**
 * Live sync from Reddit for one term: one demand-signal scan across the
 * given subreddits (single fetch per subreddit, sequential), then persist
 * as a Trend with source 'reddit'. Reddit counts are engagement signals,
 * never search volume — so no opportunity score is computed and no
 * KeywordDailyMetric demand estimate is recorded from Reddit.
 */
export async function syncRedditTrend(workspaceId, { term, subreddits } = {}) {
  if (!term) throw ApiError.badRequest('term is required');
  const adapter = new RedditAdapter();
  const signal = await adapter.demandSignal(term, subreddits);
  const ok = signal.perSubreddit.filter((s) => !s.error);
  const failed = signal.perSubreddit.filter((s) => s.error);
  if (ok.length === 0) {
    throw ApiError.badRequest(`Reddit demand signal failed for every subreddit: ${failed.map((s) => `${s.subreddit}: ${s.error}`).join('; ')}`);
  }
  const totalPosts = ok.reduce((s, x) => s + x.postCount, 0);
  const totalScore = ok.reduce((s, x) => s + x.totalScore, 0);
  const totalComments = ok.reduce((s, x) => s + x.totalComments, 0);
  const stored = await storeFetchedTrend(workspaceId, {
    topic: term,
    source: 'reddit',
    sourceUrl: `https://www.reddit.com/search/?q=${encodeURIComponent(term)}`,
    description: `Reddit demand signal: ${totalPosts} matching posts, ${totalScore} upvotes, ${totalComments} comments across ${ok.map((s) => `r/${s.subreddit}`).join(', ')} (last month).`,
    competitionIndicators: {
      redditPosts: totalPosts,
      redditUpvotes: totalScore,
      redditComments: totalComments,
      perSubreddit: ok.map((s) => ({ subreddit: s.subreddit, postCount: s.postCount, totalScore: s.totalScore, totalComments: s.totalComments })),
      failedSubreddits: failed.map((s) => ({ subreddit: s.subreddit, error: s.error })),
    },
  });
  // Overwrite the generic "no score" explanation with a Reddit-specific one.
  stored.trend.scoreExplanation = 'Score not computed: Reddit engagement is a demand signal, not search volume — competition and commercial-relevance inputs are still missing.';
  return { term, hasData: true, signal, ...stored };
}

export default { listTrends, getTrend, opportunities, storeFetchedTrend, syncGoogleTrend, syncRedditTrend };
