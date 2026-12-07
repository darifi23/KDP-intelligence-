/**
 * AI public API.
 *
 * Route-facing functions (used by routes/ai.js — keep these signatures):
 *   analyzeWorkspace(workspaceId, options) — aggregate REAL workspace data
 *     from the DB, run the deterministic analyst, optionally add LLM prose
 *     (only when an AI provider is configured), and persist the top
 *     recommendations as AiInsight documents.
 *   listInsights(workspaceId, options) — read stored AiInsight documents.
 *
 * Pure analysis functions are also re-exported for services/jobs/tests:
 *   analyze, scoreOpportunity, rankOpportunities, dailySummary,
 *   weeklyReport, monthlyReport, renderText.
 *
 * Honesty: when the workspace has no data, analyzeWorkspace returns
 * available:false with a DATA INSUFFICIENT message — never an invented
 * analysis. The LLM (when configured) only ever receives the aggregates
 * below and is forbidden from inventing numbers (see aiProvider.js).
 */

import { analyze, prioritizedRecommendations, DATA_INSUFFICIENT } from './analyst.js';
import { scoreOpportunity, rankOpportunities, growthFromInterest } from './opportunityScorer.js';
import { dailySummary, weeklyReport, monthlyReport, renderText } from './reports.js';
import {
  SalesRecord,
  RoyaltyRecord,
  KenpRecord,
  AdDailyMetric,
  SearchTerm,
  Campaign,
  KeywordTarget,
  Expense,
  AiInsight,
} from '../models/index.js';
import { fromDecimal128 } from '../utils/money.js';
import { computeRoyaltyTotals, buildRoyaltyCoverage, royaltyCoverageKey } from '../utils/royaltyTotals.js';
import { AiProvider } from '../integrations/aiProvider.js';

export { analyze, prioritizedRecommendations, DATA_INSUFFICIENT };
export { scoreOpportunity, rankOpportunities, growthFromInterest };
export { dailySummary, weeklyReport, monthlyReport, renderText };

function toISODate(d) {
  return d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
}

function defaultPeriod() {
  const end = new Date();
  const start = new Date(Date.now() - 30 * 86400000);
  return { start: toISODate(start), end: toISODate(end) };
}

/** Aggregate real workspace data into the analyst's input shape. */
export async function buildAggregates(workspaceId, options = {}) {
  const period = options.start && options.end
    ? { start: options.start, end: options.end }
    : defaultPeriod();
  const startDate = new Date(`${period.start}T00:00:00.000Z`);
  const endDate = new Date(`${period.end}T23:59:59.999Z`);
  const match = { workspaceId, date: { $gte: startDate, $lte: endDate } };

  const [salesRows, royaltyRows, kenpRows, adRows, searchRows, expenseRows] = await Promise.all([
    SalesRecord.find(match).lean(),
    RoyaltyRecord.find({ workspaceId, date: { $gte: startDate, $lte: endDate } }).lean(),
    KenpRecord.find(match).lean(),
    AdDailyMetric.find(match).lean(),
    SearchTerm.find(match).lean(),
    Expense.find({ workspaceId, date: { $gte: startDate, $lte: endDate } }).lean(),
  ]);

  // --- Sales by book (units + royalty + KENP) ------------------------------
  // Royalty double-counting rule (see utils/royaltyTotals.js): a
  // RoyaltyRecord for a (book, marketplace, month) supersedes the
  // SalesRecord.royalty for that book/marketplace/month — the same money
  // must never be added twice. Units are unaffected (only royalty dedupes).
  const royaltyCovered = buildRoyaltyCoverage(royaltyRows);
  const byBookMap = new Map();
  for (const r of salesRows) {
    const key = r.asin ?? r.title ?? 'unknown';
    const b = byBookMap.get(key) ?? { asin: r.asin ?? null, title: null, units: 0, royalty: 0, currency: r.currency ?? 'USD', marketplace: r.marketplace };
    b.units += r.units ?? 0;
    if (!royaltyCovered.has(royaltyCoverageKey(r))) b.royalty += fromDecimal128(r.royalty) ?? 0;
    if (r.marketplace) b.marketplace = r.marketplace;
    byBookMap.set(key, b);
  }
  for (const r of royaltyRows) {
    const key = r.asin ?? 'unknown';
    const b = byBookMap.get(key) ?? { asin: r.asin ?? null, title: null, units: 0, royalty: 0, currency: r.currency ?? 'USD', marketplace: r.marketplace };
    b.units += r.units ?? 0;
    b.royalty += fromDecimal128(r.royalty) ?? 0;
    byBookMap.set(key, b);
  }
  for (const r of kenpRows) {
    const key = r.asin ?? 'unknown';
    const b = byBookMap.get(key) ?? { asin: r.asin ?? null, title: null, units: 0, royalty: 0, currency: r.currency ?? 'USD', marketplace: r.marketplace };
    b.kenpRead = (b.kenpRead ?? 0) + (r.kenpPages ?? 0);
    byBookMap.set(key, b);
  }
  const byBook = [...byBookMap.values()].map((b) => ({ ...b, royalty: +b.royalty.toFixed(2) }));

  const byMarketplaceMap = new Map();
  for (const b of byBook) {
    const m = b.marketplace ?? 'amazon.com';
    const cur = byMarketplaceMap.get(m) ?? { marketplace: m, units: 0, royalty: 0 };
    cur.units += b.units;
    cur.royalty += b.royalty;
    byMarketplaceMap.set(m, cur);
  }

  // --- Ads by campaign / keyword / search term ------------------------------
  const campaignNames = new Map();
  const campaigns = await Campaign.find({ workspaceId }).lean();
  for (const c of campaigns) campaignNames.set(String(c._id), c.name);

  const keywordTexts = new Map();
  const keywords = await KeywordTarget.find({ workspaceId }).lean();
  for (const k of keywords) keywordTexts.set(String(k._id), k.text);

  const byCampaignMap = new Map();
  for (const r of adRows) {
    const key = String(r.campaignId ?? 'unknown');
    const c = byCampaignMap.get(key) ?? {
      campaignName: campaignNames.get(key) ?? 'Unknown campaign',
      campaignId: key, spend: 0, sales: 0, orders: 0, clicks: 0, impressions: 0,
    };
    c.spend += fromDecimal128(r.spend) ?? 0;
    c.sales += fromDecimal128(r.sales) ?? 0;
    c.orders += r.orders ?? 0;
    c.clicks += r.clicks ?? 0;
    c.impressions += r.impressions ?? 0;
    byCampaignMap.set(key, c);
  }
  const byCampaign = [...byCampaignMap.values()].map((c) => ({ ...c, spend: +c.spend.toFixed(2), sales: +c.sales.toFixed(2) }));

  const byKeywordMap = new Map();
  for (const r of adRows) {
    if (!r.keywordTargetId) continue;
    const key = String(r.keywordTargetId);
    const k = byKeywordMap.get(key) ?? {
      keyword: keywordTexts.get(key) ?? 'unknown', campaignName: campaignNames.get(String(r.campaignId)) ?? null,
      spend: 0, sales: 0, orders: 0, clicks: 0, impressions: 0,
    };
    k.spend += fromDecimal128(r.spend) ?? 0;
    k.sales += fromDecimal128(r.sales) ?? 0;
    k.orders += r.orders ?? 0;
    k.clicks += r.clicks ?? 0;
    k.impressions += r.impressions ?? 0;
    byKeywordMap.set(key, k);
  }
  const byKeyword = [...byKeywordMap.values()].map((k) => ({ ...k, spend: +k.spend.toFixed(2), sales: +k.sales.toFixed(2) }));

  const bySearchTermMap = new Map();
  for (const r of searchRows) {
    const key = r.term;
    const t = bySearchTermMap.get(key) ?? {
      searchTerm: r.term, campaignName: campaignNames.get(String(r.campaignId)) ?? null,
      spend: 0, sales: 0, orders: 0, clicks: 0,
    };
    t.spend += fromDecimal128(r.spend) ?? 0;
    t.sales += fromDecimal128(r.sales) ?? 0;
    t.orders += r.orders ?? 0;
    t.clicks += r.clicks ?? 0;
    bySearchTermMap.set(key, t);
  }

  // --- Finance ---------------------------------------------------------------
  // Deduplicated royalty total (same rule as above): RoyaltyRecord wins
  // over SalesRecord.royalty for the same (book, marketplace, month).
  const royaltyTotals = computeRoyaltyTotals(
    salesRows.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0 })),
    royaltyRows.map((r) => ({ asin: r.asin, bookId: r.bookId, marketplace: r.marketplace, date: r.date, royalty: fromDecimal128(r.royalty) ?? 0, status: r.status })),
  );
  const totalRoyalty = royaltyTotals.total;
  const totalAdSpend = adRows.reduce((s, r) => s + (fromDecimal128(r.spend) ?? 0), 0);
  const totalOtherExpenses = expenseRows.reduce((s, r) => s + (fromDecimal128(r.amount) ?? 0), 0);

  return {
    period,
    sales: {
      totals: {
        units: byBook.reduce((s, b) => s + b.units, 0),
        royalty: +totalRoyalty.toFixed(2),
        currency: 'USD',
      },
      byBook,
      byMarketplace: [...byMarketplaceMap.values()].map((m) => ({ ...m, royalty: +m.royalty.toFixed(2) })),
    },
    ads: {
      totals: {
        spend: +totalAdSpend.toFixed(2),
        sales: +byCampaign.reduce((s, c) => s + c.sales, 0).toFixed(2),
        orders: byCampaign.reduce((s, c) => s + c.orders, 0),
        clicks: byCampaign.reduce((s, c) => s + c.clicks, 0),
        impressions: byCampaign.reduce((s, c) => s + c.impressions, 0),
      },
      byCampaign,
      byKeyword,
      bySearchTerm: [...bySearchTermMap.values()].map((t) => ({ ...t, spend: +t.spend.toFixed(2), sales: +t.sales.toFixed(2) })),
    },
    finance: {
      totalRoyalty: +totalRoyalty.toFixed(2),
      totalSpend: +totalAdSpend.toFixed(2),
      otherExpenses: +totalOtherExpenses.toFixed(2),
      profit: +(totalRoyalty - totalAdSpend - totalOtherExpenses).toFixed(2),
      currency: 'USD',
    },
  };
}

/**
 * Route-facing analysis for a workspace.
 * @param {string|ObjectId} workspaceId
 * @param {object} options { start?, end?, bookId?, persist=true, llm=true }
 * @returns {Promise<{available:boolean, analysis?, llmSummary?, persistedInsights?}>}
 */
export async function analyzeWorkspace(workspaceId, options = {}) {
  const aggregates = await buildAggregates(workspaceId, options);
  const hasData = (aggregates.sales?.byBook?.length ?? 0) > 0 || (aggregates.ads?.byCampaign?.length ?? 0) > 0;
  if (!hasData) {
    return {
      available: false,
      reason: `${DATA_INSUFFICIENT}: no sales or advertising records for this workspace in ${aggregates.period.start} to ${aggregates.period.end}. Import a KDP or Amazon Ads report first.`,
      period: aggregates.period,
    };
  }
  const analysis = analyze(aggregates);

  // LLM prose is a bonus on top of the deterministic analysis: the
  // recommendations above are computed from the numbers either way. When
  // no provider is configured (or the call fails) the analysis stays
  // deterministic and says so honestly via `mode`.
  let llmSummary = null;
  let llmMode = 'deterministic';
  let llmProvider = null;
  let llmError = null;
  if (options.llm !== false) {
    try {
      const provider = new AiProvider();
      if (provider.configured) {
        llmSummary = await provider.summarizeAnalysis(aggregates);
        if (llmSummary) {
          llmMode = 'llm';
          llmProvider = provider.providerLabel;
        } else {
          llmError = 'LLM returned an empty summary; using deterministic analysis.';
        }
      } else {
        llmError = 'No AI provider configured (AI_API_KEY / AI_API_BASE_URL); using deterministic analysis.';
      }
    } catch (err) {
      // LLM prose is a bonus; a provider failure must not fail the analysis.
      llmSummary = null;
      llmMode = 'deterministic';
      llmError = `LLM call failed (${err.message}); using deterministic analysis.`;
    }
  }

  let persistedInsights = [];
  if (options.persist !== false) {
    const top = prioritizedRecommendations(analysis).slice(0, 5);
    const docs = top.map((rec) => ({
      workspaceId,
      type: 'recommendation',
      title: rec.recommendation.slice(0, 200),
      body: `${rec.reasoning}\n\nExpected impact: ${rec.expectedImpact}\nTime period: ${rec.timePeriod}\nSources: ${rec.sources.join(', ')}`,
      severity: rec.confidence === 'high' ? 'info' : 'info',
      status: 'unread',
      data: { supportingData: rec.supportingData, confidence: rec.confidence, expectedImpact: rec.expectedImpact, timePeriod: rec.timePeriod, sources: rec.sources },
      model: llmMode === 'llm' ? 'rule-based+llm-summary' : 'rule-based',
      mode: llmMode,
      provider: llmProvider,
    }));
    try {
      persistedInsights = await AiInsight.insertMany(docs);
    } catch {
      persistedInsights = [];
    }
  }

  return { available: true, analysis, llmSummary, mode: llmMode, provider: llmProvider, llmError, persistedInsights: persistedInsights.length, period: aggregates.period };
}

/** Read stored insights for a workspace (route-facing). */
export async function listInsights(workspaceId, { type, status, limit = 20 } = {}) {
  const filter = { workspaceId };
  if (type) filter.type = type;
  if (status) filter.status = status;
  return AiInsight.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
}

export default { analyzeWorkspace, listInsights, buildAggregates, analyze, scoreOpportunity, rankOpportunities, dailySummary, weeklyReport, monthlyReport, renderText };
