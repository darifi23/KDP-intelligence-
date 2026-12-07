# AI (`server/src/ai/`)

Deterministic, real-data-only analysis. The AI layer **never fabricates
sales, metrics or volumes**: every recommendation is computed from
aggregates the caller supplies, and every question whose data is missing
is answered with `DATA INSUFFICIENT` — explicitly, in the response.

## Files

| File | Purpose |
|---|---|
| `analyst.js` | `analyze(aggregates)` — top-profit books, losing campaigns, keywords with clicks but no orders, budget reallocation, best marketplaces, converting search terms, weekly changes, trend opportunities, finance summary |
| `opportunityScorer.js` | Trend opportunity score 0–100 with an explained formula + per-component breakdown |
| `reports.js` | `dailySummary` / `weeklyReport` / `monthlyReport` generators + plain-text rendering (used by notifications) |
| `index.js` | Public API incl. route-facing `analyzeWorkspace(workspaceId, options)` and `listInsights(workspaceId, options)` (used by `routes/ai.js`) |

## Recommendation shape

Every recommendation has: `recommendation`, `supportingData` (the exact
numbers), `reasoning`, `confidence` (`high`|`medium`|`low`),
`expectedImpact`, `timePeriod`, `sources` (e.g. which import the data
came from).

## Analyst input shape

```js
analyze({
  period: { start: '2026-11-01', end: '2026-11-30' },
  sales: { totals: { units, royalty, currency }, byBook: [{ asin, title, units, royalty, marketplace, kenpRead? }] },
  ads: {
    totals: { spend, sales, orders, clicks, impressions },
    byCampaign: [{ campaignName, spend, sales, orders, clicks, impressions, acos? }],
    byKeyword: [{ keyword, campaignName, spend, sales, orders, clicks }],
    bySearchTerm: [{ searchTerm, keyword?, campaignName, spend, sales, orders, clicks }],
  },
  finance: { totalRoyalty, totalSpend, profit, currency },
  trends: [{ term, interest }],
  previousPeriod: { sales: { totals: { units, royalty } } }, // for weekly changes
})
```

All sections are optional. `analyzeWorkspace()` builds this shape from
the real models (`SalesRecord`, `RoyaltyRecord`, `KenpRecord`,
`AdDailyMetric`, `SearchTerm`, `Campaign`, `KeywordTarget`, `Expense`)
via `buildAggregates()` and persists the top 5 recommendations as
`AiInsight` documents (unless `options.persist === false`).

## Opportunity scorer

```
score = demand×0.30 + growth×0.25 + (100−competition)×0.20
      + commercialRelevance×0.15 + seasonality×0.10
```

Each component is 0–100. Missing components are **excluded** and the
weights re-normalized over the components present (the result says which
components were missing). `scoreOpportunity()` returns the full
`breakdown` with each component's weight, contribution and explanation,
plus a `grade` (`strong` ≥75, `promising` ≥55, `weak` ≥35, `poor` <35,
`insufficient-data` when nothing was supplied). `growthFromInterest(now,
before)` maps interest change to the 0–100 growth component (50 = flat).

## LLM (optional, via `integrations/aiProvider.js`)

The LLM is only a **writing assistant**: `analyzeWorkspace()` may ask it
to summarize the same aggregates into prose (`options.llm !== false`).
The system prompt forbids inventing numbers, and a provider failure never
fails the analysis — the rule-based recommendations stand on their own.
Env: `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL` (any OpenAI-compatible
endpoint). When unset, `AiProvider` reports `not-configured` and no LLM
call is attempted.

> Note: `config/env.js` currently validates `AI_PROVIDER` as
> `openai|anthropic|none` and does not include `AI_API_BASE_URL`. The AI
> provider reads `process.env` directly, so it works without a change
> there — but the config agent should add `AI_API_BASE_URL` to the env
> schema (and an `anthropic` adapter is still TODO; only OpenAI-compatible
> endpoints are supported today).

## Running the demo seed

```bash
DEMO_SEED=true node server/scripts/seed-demo.js
```

Creates a separate `demo-workspace` with obviously-named DEMO books,
campaigns, sales and ads. Refuses to run unless `DEMO_SEED=true` and
refuses in production (`NODE_ENV=production`). Demo data lives only in
that workspace and is never mixed with real data.

## Limitations (honest)

- Amazon KDP has no universal public API for publisher reporting; analysis
  only sees what the user imported. No scraping, no credential capture, no
  CAPTCHA/rate-limit/ToS bypass — ever.
- Amazon Ads API needs registration/approval; until then Ads analysis
  only sees imported Ads CSV/XLSX reports.
- Keyword-level daily metrics now persist (`KeywordDailyMetric`, one row
  per keyword + marketplace + calendar day; upserted by
  `services/keywordsService.js:recordKeywordDailyMetric`, read back via
  `getKeywordHistory` / `GET /research/keywords/:id/history`). The
  "keywords with clicks but no orders" answer still needs ad-side keyword
  metrics to be joined to it — the model alone does not prove orders.
- Trend interest is a demand signal, not a sales promise — the analyst
  says so in its reasoning and gives trend recommendations `low`
  confidence.
- ACOS etc. are computed from imported numbers with `utils/analytics.js`
  semantics (null when the denominator is zero — never Infinity/NaN in
  stored reports; the analyst shows "no sales" for zero-sale campaigns).
