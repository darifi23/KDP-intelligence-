/**
 * Opportunity scorer — trend opportunity score 0-100, EXPLAINED.
 *
 * Formula (weights sum to 100):
 *   score = demand * 0.30 + growth * 0.25 + (100 - competition) * 0.20
 *         + commercialRelevance * 0.15 + seasonality * 0.10
 *
 * Each component is 0-100 and is returned in `breakdown` with its weight,
 * its weighted contribution, and a plain-language explanation, so the user
 * can see exactly WHY a niche scored what it did. No component is ever
 * guessed: when an input is missing the component is reported as
 * DATA INSUFFICIENT and excluded from the score (weights re-normalized
 * over the components that DO have data), and the result says so.
 *
 * Component definitions:
 *   demand (30)               — relative search interest (0-100), e.g. from
 *                               Google Trends interest or keyword volume,
 *                               normalized to 0-100 by the caller.
 *   growth (25)               — trend momentum: interest now vs interest
 *                               in an earlier window, mapped to 0-100
 *                               (50 = flat, >50 = growing, <50 = shrinking).
 *   competition (20, inverse) — how crowded the niche is (0 = empty,
 *                               100 = saturated). Inverted: a score of 20
 *                               competition contributes 80 * 0.20.
 *   commercialRelevance (15)  — does the niche match books the user can
 *                               actually sell (format, audience, price)?
 *                               Caller-supplied 0-100 judgement.
 *   seasonality (10)          — is demand in-season right now? 0-100,
 *                               caller-supplied (e.g. from historical
 *                               monthly interest). 50 = neutral / unknown.
 */

export const WEIGHTS = {
  demand: 0.3,
  growth: 0.25,
  competitionInverse: 0.2,
  commercialRelevance: 0.15,
  seasonality: 0.1,
};

function clamp01(n) {
  if (n == null || !Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Number(n)));
}

function grade(score) {
  if (score == null) return 'insufficient-data';
  if (score >= 75) return 'strong';
  if (score >= 55) return 'promising';
  if (score >= 35) return 'weak';
  return 'poor';
}

/**
 * Score one opportunity.
 * @param {object} input
 * @param {string} input.term  the niche / keyword / topic
 * @param {number} [input.demand] 0-100
 * @param {number} [input.growth] 0-100 (50 = flat)
 * @param {number} [input.competition] 0-100 (higher = more crowded)
 * @param {number} [input.commercialRelevance] 0-100
 * @param {number} [input.seasonality] 0-100 (50 = neutral)
 * @param {string} [input.source] where the inputs came from
 * @returns {{ term, score, grade, breakdown, missing, explanation, sources }}
 */
export function scoreOpportunity(input = {}) {
  const demand = clamp01(input.demand);
  const growth = clamp01(input.growth);
  const competition = clamp01(input.competition);
  const commercialRelevance = clamp01(input.commercialRelevance);
  const seasonality = clamp01(input.seasonality);

  const components = [
    {
      key: 'demand',
      label: 'Demand',
      weight: WEIGHTS.demand,
      value: demand,
      contribution: demand == null ? null : +(demand * WEIGHTS.demand).toFixed(2),
      explanation: demand == null
        ? 'No demand data supplied — score excludes this component.'
        : `Relative search interest ${demand}/100. Higher means more people are searching for this topic.`,
    },
    {
      key: 'growth',
      label: 'Growth',
      weight: WEIGHTS.growth,
      value: growth,
      contribution: growth == null ? null : +(growth * WEIGHTS.growth).toFixed(2),
      explanation: growth == null
        ? 'No growth data supplied — score excludes this component.'
        : growth > 50
          ? `Interest is growing (${growth}/100, 50 = flat). Rising demand is a good time to enter.`
          : growth < 50
            ? `Interest is shrinking (${growth}/100, 50 = flat). Entering a declining niche is risky.`
            : 'Interest is flat (50/100). No momentum either way.',
    },
    {
      key: 'competitionInverse',
      label: 'Competition (inverse)',
      weight: WEIGHTS.competitionInverse,
      value: competition == null ? null : 100 - competition,
      rawCompetition: competition,
      contribution: competition == null ? null : +((100 - competition) * WEIGHTS.competitionInverse).toFixed(2),
      explanation: competition == null
        ? 'No competition data supplied — score excludes this component.'
        : `Competition ${competition}/100 → inverted to ${100 - competition}/100. Less crowded niches score higher.`,
    },
    {
      key: 'commercialRelevance',
      label: 'Commercial relevance',
      weight: WEIGHTS.commercialRelevance,
      value: commercialRelevance,
      contribution: commercialRelevance == null ? null : +(commercialRelevance * WEIGHTS.commercialRelevance).toFixed(2),
      explanation: commercialRelevance == null
        ? 'No commercial-relevance judgement supplied — score excludes this component.'
        : `Fit with books you can sell: ${commercialRelevance}/100. A high-demand niche you cannot serve is worthless.`,
    },
    {
      key: 'seasonality',
      label: 'Seasonality',
      weight: WEIGHTS.seasonality,
      value: seasonality,
      contribution: seasonality == null ? null : +(seasonality * WEIGHTS.seasonality).toFixed(2),
      explanation: seasonality == null
        ? 'No seasonality data supplied — score excludes this component.'
        : `In-season fit right now: ${seasonality}/100 (50 = neutral). Seasonal demand that is peaking now is worth acting on quickly.`,
    },
  ];

  const present = components.filter((c) => c.contribution != null);
  const missing = components.filter((c) => c.contribution == null).map((c) => c.key);
  const totalWeight = present.reduce((s, c) => s + c.weight, 0);
  const rawScore = present.reduce((s, c) => s + c.contribution, 0);
  // Re-normalize so a missing component does not silently drag the score down.
  const score = totalWeight > 0 ? +(rawScore / totalWeight).toFixed(1) : null;

  const explanation = score == null
    ? 'DATA INSUFFICIENT: no component had data, so no score can be computed.'
    : missing.length > 0
      ? `Score ${score}/100 (${grade(score)}) computed from ${present.length} of 5 components; missing: ${missing.join(', ')}. Weights were re-normalized over the available components, so the score is comparable but less certain.`
      : `Score ${score}/100 (${grade(score)}). Demand ${demand}×30% + growth ${growth}×25% + low-competition ${100 - competition}×20% + relevance ${commercialRelevance}×15% + seasonality ${seasonality}×10%.`;

  return {
    term: input.term ?? null,
    score,
    grade: grade(score),
    breakdown: components,
    missing,
    explanation,
    formula: 'demand×0.30 + growth×0.25 + (100−competition)×0.20 + commercialRelevance×0.15 + seasonality×0.10 (weights re-normalized when a component is missing)',
    sources: input.source ? [input.source] : [],
    scoredAt: new Date().toISOString(),
  };
}

/** Score a list of opportunities and rank best-first (null scores last). */
export function rankOpportunities(inputs = []) {
  return inputs
    .map((i) => scoreOpportunity(i))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

/**
 * Growth helper: map "interest now vs interest before" to the 0-100 growth
 * component (50 = flat, 100 = doubled or more, 0 = vanished).
 */
export function growthFromInterest(now, before) {
  if (now == null || before == null || before <= 0) return null;
  const ratio = now / before;
  return Math.max(0, Math.min(100, Math.round(50 + (ratio - 1) * 50)));
}

export default { scoreOpportunity, rankOpportunities, growthFromInterest, WEIGHTS };
