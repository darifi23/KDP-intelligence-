/**
 * AI Analyst — analyzes REAL app data only.
 *
 * The analyst is a pure, deterministic function over aggregates the caller
 * supplies (sales / ads / books / finance / trends). It NEVER fetches data
 * itself, NEVER invents sales, metrics or volumes, and says
 * `DATA INSUFFICIENT` explicitly whenever the data needed for an answer is
 * missing. An optional LLM (see integrations/aiProvider.js) may turn the
 * same aggregates into prose, but the recommendations below are computed
 * from the numbers — the LLM never originates a number.
 *
 * Every recommendation has the same shape:
 *   {
 *     recommendation: string,   // what to do
 *     supportingData: object,   // the exact numbers behind it
 *     reasoning: string,        // why, in plain language
 *     confidence: 'high'|'medium'|'low',
 *     expectedImpact: string,   // e.g. "Save ~$12.40/week in wasted spend"
 *     timePeriod: string,       // the period the data covers
 *     sources: string[],        // e.g. ['kdp-sales import #…', 'ads-keyword import #…']
 *   }
 *
 * Input shape (all sections optional — missing sections produce
 * DATA INSUFFICIENT notes instead of answers):
 *   {
 *     period: { start: 'yyyy-mm-dd', end: 'yyyy-mm-dd' },
 *     sales: { totals: { units, royalty, currency }, byBook: [{ asin, title, units, royalty, currency, kenpRead? }] },
 *     ads: {
 *       totals: { spend, sales, orders, clicks, impressions },
 *       byCampaign: [{ campaignName, campaignId?, spend, sales, orders, clicks, impressions, acos? }],
 *       byKeyword: [{ keyword, campaignName, spend, sales, orders, clicks, impressions }],
 *       bySearchTerm: [{ searchTerm, keyword?, campaignName, spend, sales, orders, clicks }]
 *     },
 *     finance: { totalRoyalty, totalSpend, profit, currency },
 *     trends: [{ term, interest, date? }]
 *   }
 */

export const DATA_INSUFFICIENT = 'DATA INSUFFICIENT';

function money(n, currency = 'USD') {
  if (n == null || !Number.isFinite(n)) return 'n/a';
  return `${currency} ${Number(n).toFixed(2)}`;
}

function pct(n) {
  if (n == null || !Number.isFinite(n)) return 'n/a';
  return `${Number(n).toFixed(1)}%`;
}

function acosOf(c) {
  if (c.acos != null) return Number(c.acos);
  if (c.sales > 0) return (c.spend / c.sales) * 100;
  return c.spend > 0 ? Infinity : null;
}

function periodLabel(input) {
  const p = input.period;
  if (!p?.start && !p?.end) return 'unknown period';
  return `${p.start ?? '?'} to ${p.end ?? '?'}`;
}

/**
 * Run the full analysis. Returns { period, dataCoverage, summary,
 * recommendations, dataInsufficient, generatedAt }.
 */
export function analyze(input = {}) {
  const period = periodLabel(input);
  const recommendations = [];
  const dataInsufficient = [];
  const sources = [];
  if (input.sales?._trace?.importBatchId) sources.push(`kdp import ${input.sales._trace.importBatchId}`);
  if (input.ads?._trace?.importBatchId) sources.push(`ads import ${input.ads._trace.importBatchId}`);

  const hasSales = Array.isArray(input.sales?.byBook) && input.sales.byBook.length > 0;
  const hasAds = Array.isArray(input.ads?.byCampaign) && input.ads.byCampaign.length > 0;
  const hasKeywords = Array.isArray(input.ads?.byKeyword) && input.ads.byKeyword.length > 0;
  const hasSearchTerms = Array.isArray(input.ads?.bySearchTerm) && input.ads.bySearchTerm.length > 0;
  const hasFinance = input.finance != null;
  const hasTrends = Array.isArray(input.trends) && input.trends.length > 0;

  const dataCoverage = {
    sales: hasSales ? `${input.sales.byBook.length} books` : DATA_INSUFFICIENT,
    adsCampaigns: hasAds ? `${input.ads.byCampaign.length} campaigns` : DATA_INSUFFICIENT,
    adsKeywords: hasKeywords ? `${input.ads.byKeyword.length} keywords` : DATA_INSUFFICIENT,
    adsSearchTerms: hasSearchTerms ? `${input.ads.bySearchTerm.length} search terms` : DATA_INSUFFICIENT,
    finance: hasFinance ? 'available' : DATA_INSUFFICIENT,
    trends: hasTrends ? `${input.trends.length} trend points` : DATA_INSUFFICIENT,
  };

  // --- 1. Top-profit books -------------------------------------------------
  if (hasSales) {
    const ranked = [...input.sales.byBook]
      .map((b) => ({ ...b, profit: (b.royalty ?? 0) }))
      .sort((a, b) => b.profit - a.profit);
    const top = ranked.slice(0, 3);
    const totalRoyalty = ranked.reduce((s, b) => s + (b.royalty ?? 0), 0);
    recommendations.push({
      recommendation: `Focus promotion on your top earners: ${top.map((b) => `"${b.title}"`).join(', ')}.`,
      supportingData: {
        topBooks: top.map((b) => ({ title: b.title, asin: b.asin, units: b.units, royalty: b.royalty })),
        totalRoyalty,
        topSharePct: totalRoyalty > 0 ? +((top.reduce((s, b) => s + (b.royalty ?? 0), 0) / totalRoyalty) * 100).toFixed(1) : null,
      },
      reasoning: 'These books already earn the most royalty in the period, so additional visibility (ads, price tests, cross-promotion) has the highest expected return.',
      confidence: 'high',
      expectedImpact: `Protect and grow the ${totalRoyalty > 0 ? pct(top.reduce((s, b) => s + (b.royalty ?? 0), 0) / totalRoyalty * 100) : 'n/a'} of royalty these books already generate.`,
      timePeriod: period,
      sources: sources.length ? sources : ['kdp-sales data'],
    });
  } else {
    dataInsufficient.push('Top-profit books: no sales data imported for this period. Import a KDP sales/royalty report first.');
  }

  // --- 2. Losing campaigns (ACOS > 100% or spend with zero sales) ---------
  if (hasAds) {
    const losing = input.ads.byCampaign
      .map((c) => ({ ...c, acos: acosOf(c) }))
      .filter((c) => (c.acos != null && c.acos > 100) || ((c.sales ?? 0) === 0 && (c.spend ?? 0) > 0))
      .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0));
    if (losing.length > 0) {
      const wasted = losing.reduce((s, c) => s + (c.spend ?? 0), 0);
      recommendations.push({
        recommendation: `Pause or cut bids on ${losing.length} losing campaign(s): ${losing.slice(0, 5).map((c) => `"${c.campaignName}"`).join(', ')}.`,
        supportingData: {
          losingCampaigns: losing.map((c) => ({ campaignName: c.campaignName, spend: c.spend, sales: c.sales, orders: c.orders, acos: c.acos === Infinity ? 'no sales' : +c.acos.toFixed(1) })),
          totalWastedSpend: +wasted.toFixed(2),
        },
        reasoning: 'ACOS above 100% means the campaign spends more on ads than it earns in attributed sales; campaigns with spend and zero orders earn nothing at all.',
        confidence: 'high',
        expectedImpact: `Save ~${money(wasted)} of spend per period if paused (based on this period's spend).`,
        timePeriod: period,
        sources: sources.length ? sources : ['ads-campaign data'],
      });
    }
  } else {
    dataInsufficient.push('Losing campaigns: no Amazon Ads campaign data imported for this period.');
  }

  // --- 3. Keywords with clicks but no orders -------------------------------
  if (hasKeywords) {
    const wasteful = input.ads.byKeyword
      .filter((k) => (k.clicks ?? 0) >= 5 && (k.orders ?? 0) === 0)
      .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0))
      .slice(0, 10);
    if (wasteful.length > 0) {
      const wasted = wasteful.reduce((s, k) => s + (k.spend ?? 0), 0);
      recommendations.push({
        recommendation: `Review ${wasteful.length} keyword(s) with clicks but no orders — consider lowering bids or adding as negative keywords: ${wasteful.slice(0, 5).map((k) => `"${k.keyword}"`).join(', ')}.`,
        supportingData: {
          keywords: wasteful.map((k) => ({ keyword: k.keyword, campaignName: k.campaignName, clicks: k.clicks, spend: k.spend, orders: k.orders ?? 0 })),
          totalWastedSpend: +wasted.toFixed(2),
        },
        reasoning: 'Five or more clicks with zero orders is a repeated signal that the keyword brings traffic that does not buy. Check relevance to the book before cutting — a keyword can be early in its learning phase.',
        confidence: 'medium',
        expectedImpact: `Save ~${money(wasted)} per period if bids are cut or the keywords are negated.`,
        timePeriod: period,
        sources: sources.length ? sources : ['ads-keyword data'],
      });
    }
  } else {
    dataInsufficient.push('Keywords with clicks but no orders: no keyword report imported for this period.');
  }

  // --- 4. Budget reallocation ----------------------------------------------
  if (hasAds) {
    const winners = input.ads.byCampaign
      .map((c) => ({ ...c, acos: acosOf(c) }))
      .filter((c) => (c.orders ?? 0) > 0 && c.acos != null && c.acos !== Infinity && c.acos < 50)
      .sort((a, b) => a.acos - b.acos);
    const losersSpend = input.ads.byCampaign
      .map((c) => ({ ...c, acos: acosOf(c) }))
      .filter((c) => c.acos != null && (c.acos > 100 || c.acos === Infinity))
      .reduce((s, c) => s + (c.spend ?? 0), 0);
    if (winners.length > 0 && losersSpend > 0) {
      recommendations.push({
        recommendation: `Reallocate ~${money(losersSpend)} from losing campaigns to your best-ACOS campaigns: ${winners.slice(0, 3).map((c) => `"${c.campaignName}" (ACOS ${pct(c.acos)})`).join(', ')}.`,
        supportingData: {
          winners: winners.slice(0, 3).map((c) => ({ campaignName: c.campaignName, acos: +c.acos.toFixed(1), spend: c.spend, sales: c.sales })),
          losersSpend: +losersSpend.toFixed(2),
        },
        reasoning: 'Campaigns with ACOS under 50% earn at least $2 of sales per $1 of spend; moving budget from campaigns that lose money to campaigns that profit is the highest-leverage change available.',
        confidence: 'medium',
        expectedImpact: `Same total budget, higher expected sales — the reallocated ${money(losersSpend)} would earn at the winners' ACOS instead of losing money.`,
        timePeriod: period,
        sources: sources.length ? sources : ['ads-campaign data'],
      });
    } else if (winners.length === 0) {
      dataInsufficient.push('Budget reallocation: no campaign with ACOS under 50% and at least one order in this period, so there is no proven winner to move budget to.');
    }
  }

  // --- 5. Best marketplaces -------------------------------------------------
  if (hasSales) {
    const byMarket = {};
    for (const b of input.sales.byBook) {
      const m = b.marketplace ?? 'unknown';
      byMarket[m] = byMarket[m] ?? { marketplace: m, units: 0, royalty: 0 };
      byMarket[m].units += b.units ?? 0;
      byMarket[m].royalty += b.royalty ?? 0;
    }
    const ranked = Object.values(byMarket).sort((a, b) => b.royalty - a.royalty);
    if (ranked.length > 1) {
      recommendations.push({
        recommendation: `Your best marketplace is ${ranked[0].marketplace} (${money(ranked[0].royalty)} royalty). Consider marketplace-specific pricing/ads there first.`,
        supportingData: { marketplaces: ranked.map((m) => ({ ...m, royalty: +m.royalty.toFixed(2) })) },
        reasoning: 'Royalty is concentrated by marketplace; effort spent where the money already is has the best payoff.',
        confidence: 'high',
        expectedImpact: 'Focus, not new spend — prioritize the marketplace already earning the most.',
        timePeriod: period,
        sources: sources.length ? sources : ['kdp-sales data'],
      });
    }
  }

  // --- 6. Search terms worth targeting --------------------------------------
  if (hasSearchTerms) {
    const winners = input.ads.bySearchTerm
      .filter((t) => (t.orders ?? 0) > 0)
      .sort((a, b) => (b.orders ?? 0) - (a.orders ?? 0))
      .slice(0, 5);
    if (winners.length > 0) {
      recommendations.push({
        recommendation: `Add these converting customer search terms as exact-match keywords: ${winners.map((t) => `"${t.searchTerm}"`).join(', ')}.`,
        supportingData: {
          searchTerms: winners.map((t) => ({ searchTerm: t.searchTerm, orders: t.orders, sales: t.sales, spend: t.spend, campaignName: t.campaignName })),
        },
        reasoning: 'These are the actual words customers typed before buying. Targeting them exactly captures proven demand instead of guessing keywords.',
        confidence: 'high',
        expectedImpact: 'More efficient spend: exact-match on proven terms usually converts better than broad match.',
        timePeriod: period,
        sources: sources.length ? sources : ['ads-search-term data'],
      });
    } else {
      dataInsufficient.push('Search-term opportunities: no search term with an order in this period, so no proven term to promote to exact match.');
    }
  } else {
    dataInsufficient.push('Search-term opportunities: no search-term report imported for this period.');
  }

  // --- 7. Weekly changes -----------------------------------------------------
  if (input.previousPeriod && hasSales) {
    const prev = input.previousPeriod.sales?.totals ?? {};
    const cur = input.sales.totals ?? {};
    const changes = {};
    if (prev.royalty != null && cur.royalty != null) {
      changes.royaltyChangePct = prev.royalty === 0 ? null : +(((cur.royalty - prev.royalty) / prev.royalty) * 100).toFixed(1);
    }
    if (prev.units != null && cur.units != null) {
      changes.unitsChangePct = prev.units === 0 ? null : +(((cur.units - prev.units) / prev.units) * 100).toFixed(1);
    }
    recommendations.push({
      recommendation: changes.royaltyChangePct == null
        ? 'Weekly change: not enough previous-period data to compute a change.'
        : `Royalty ${changes.royaltyChangePct >= 0 ? 'rose' : 'fell'} ${Math.abs(changes.royaltyChangePct)}% vs the previous period (${money(prev.royalty)} → ${money(cur.royalty)}).`,
      supportingData: { previous: prev, current: cur, changes },
      reasoning: 'Week-over-week change shows whether the business is growing or shrinking, before any single campaign is judged.',
      confidence: 'medium',
      expectedImpact: 'Direction, not a fix — use it to decide whether to scale winners or stop the bleed.',
      timePeriod: period,
      sources: sources.length ? sources : ['kdp-sales data'],
    });
  } else if (!input.previousPeriod) {
    dataInsufficient.push('Weekly changes: no previous-period data supplied, so no change can be computed.');
  }

  // --- 8. Trend opportunities ----------------------------------------------
  if (hasTrends) {
    const rising = [...input.trends]
      .filter((t) => t.interest != null)
      .sort((a, b) => b.interest - a.interest)
      .slice(0, 3);
    if (rising.length > 0) {
      recommendations.push({
        recommendation: `Trend signal: interest is highest for ${rising.map((t) => `"${t.term}" (${t.interest}/100)`).join(', ')}. Check whether a book (or a new title) fits before acting.`,
        supportingData: { trends: rising },
        reasoning: 'Trend interest is a demand signal, not a sales promise — it says people are searching, not buying. Treat it as a lead for research, not as a forecast.',
        confidence: 'low',
        expectedImpact: 'Possible new title / keyword angle — validate with keyword data before spending.',
        timePeriod: period,
        sources: ['google-trends data'],
      });
    }
  } else {
    dataInsufficient.push('Trend opportunities: no trend data imported for this period.');
  }

  // --- 9. Finance summary ----------------------------------------------------
  if (hasFinance) {
    const f = input.finance;
    const profit = (f.totalRoyalty ?? 0) - (f.totalSpend ?? 0);
    recommendations.push({
      recommendation: profit >= 0
        ? `Net profit for the period is ${money(profit, f.currency)} (royalty ${money(f.totalRoyalty, f.currency)} − ad spend ${money(f.totalSpend, f.currency)}). Keep scaling what works.`
        : `Net loss for the period is ${money(-profit, f.currency)} (royalty ${money(f.totalRoyalty, f.currency)} − ad spend ${money(f.totalSpend, f.currency)}). Cut losing spend before adding budget.`,
      supportingData: { totalRoyalty: f.totalRoyalty, totalSpend: f.totalSpend, profit: +profit.toFixed(2), currency: f.currency ?? 'USD' },
      reasoning: 'Profit is royalty minus ad spend; a profitable period means the ads are paying for themselves, a loss means they are not.',
      confidence: 'high',
      expectedImpact: profit >= 0 ? 'Sustain profitability — reinvest a share of profit into proven campaigns.' : `Stop the ${money(-profit, f.currency)} bleed: pause losing campaigns first.`,
      timePeriod: period,
      sources: sources.length ? sources : ['finance data'],
    });
  }

  const summary = recommendations.length === 0
    ? `${DATA_INSUFFICIENT}: no usable sales, ads or finance data was supplied for ${period}. Import a KDP report to get an analysis.`
    : `Analysis for ${period}: ${recommendations.length} recommendation(s) from real imported data. ` +
      `${dataInsufficient.length > 0 ? `${dataInsufficient.length} question(s) could not be answered — see dataInsufficient.` : 'All questions had data.'}`;

  return {
    period,
    generatedAt: new Date().toISOString(),
    dataCoverage,
    summary,
    recommendations,
    dataInsufficient,
  };
}

/**
 * Priorities: the recommendations ordered by expected value —
 * stop losses first, then grow winners.
 */
export function prioritizedRecommendations(analysis) {
  const order = { high: 0, medium: 1, low: 2 };
  return [...(analysis.recommendations ?? [])].sort((a, b) => order[a.confidence] - order[b.confidence]);
}

export default { analyze, prioritizedRecommendations, DATA_INSUFFICIENT };
