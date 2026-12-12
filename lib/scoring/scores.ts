// Deterministic scoring (plan section 8): chart, news, market mood and company facts. The LLM only adjusts the result by a bounded amount.

export type Signal = 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';

export const NEWS_HALF_LIFE_DAYS = 5;
export const MAX_LLM_ADJUSTMENT = 15;
export const MAX_NUDGE_SCALE = 1.5;
export const MAX_SCALED_ADJUSTMENT = MAX_LLM_ADJUSTMENT * MAX_NUDGE_SCALE;
const IMPACT_WEIGHTS: Record<string, number> = { low: 0.5, medium: 1, high: 2 };

// Exported so the plain-language explanations (lib/notify/explain.ts) show the same maths.
export const TECHNICAL_WEIGHT = 0.4;
export const NEWS_WEIGHT = 0.3;
export const MARKET_WEIGHT = 0.15;
export const FACTS_WEIGHT = 0.15; // company facts: value, growth, quality, insiders, big holders, unusual activity

// The weights can be tuned by the self-calibration (lib/scoring/calibration.ts); these are the defaults.
export interface ScoreWeights {
  technical: number;
  news: number;
  market: number;
  facts: number;
}

export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = { technical: TECHNICAL_WEIGHT, news: NEWS_WEIGHT, market: MARKET_WEIGHT, facts: FACTS_WEIGHT };

// Weights saved before the company-facts part existed: give it its default share and scale the rest to fit.
export function withAllParts(weights: Partial<ScoreWeights> | null | undefined): ScoreWeights {
  if (!weights || weights.technical === undefined || weights.news === undefined || weights.market === undefined) return DEFAULT_SCORE_WEIGHTS;
  if (typeof weights.facts === 'number') return weights as ScoreWeights;
  const rest = 1 - FACTS_WEIGHT;
  const total = weights.technical + weights.news + weights.market || 1;
  return {
    technical: (weights.technical / total) * rest,
    news: (weights.news / total) * rest,
    market: (weights.market / total) * rest,
    facts: FACTS_WEIGHT,
  };
}

export const STRONG_THRESHOLD = 50;
export const NORMAL_THRESHOLD = 20;

export interface NewsItemInput {
  sentiment: number; // -1..+1
  impact: string | null;
  sourceWeight: number;
  relevance: number;
  ageDays: number;
}

export interface NewsScore {
  score: number; // -1..+1
  coverage: number;
}

export function newsScore(items: NewsItemInput[]): NewsScore {
  let weightedSentiment = 0;
  let totalWeight = 0;
  for (const item of items) {
    const impactWeight = IMPACT_WEIGHTS[item.impact ?? 'medium'] ?? 1;
    const decay = Math.pow(0.5, item.ageDays / NEWS_HALF_LIFE_DAYS);
    const weight = item.sourceWeight * item.relevance * impactWeight * decay;
    weightedSentiment += weight * item.sentiment;
    totalWeight += weight;
  }
  if (totalWeight === 0) return { score: 0, coverage: 0 };
  return { score: weightedSentiment / totalWeight, coverage: totalWeight };
}

export interface TechnicalInput {
  close: number;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  macd: number | null;
  macdSignal: number | null;
  volRatio20d: number | null;
  stockReturn20d: number | null;
  aspiReturn20d: number | null;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// Returns -100..+100 from trend, momentum, volume confirmation and strength vs ASPI.
export function technicalScore(input: TechnicalInput): number {
  let trend = 0;
  if (input.sma20 !== null) trend += input.close > input.sma20 ? 15 : -15;
  if (input.sma50 !== null) trend += input.close > input.sma50 ? 15 : -15;
  if (input.sma20 !== null && input.sma50 !== null) trend += input.sma20 > input.sma50 ? 10 : -10;

  let momentum = 0;
  if (input.rsi14 !== null) {
    if (input.rsi14 > 70) momentum -= 10; // overbought
    else if (input.rsi14 < 30) momentum += 10; // oversold bounce
    else momentum += (input.rsi14 - 50) / 4;
  }
  if (input.macd !== null && input.macdSignal !== null) momentum += input.macd > input.macdSignal ? 10 : -10;

  // High volume only confirms the direction the trend already points to.
  let volume = 0;
  if (input.volRatio20d !== null && input.volRatio20d > 1.5) volume = trend >= 0 ? 10 : -10;

  let relativeStrength = 0;
  if (input.stockReturn20d !== null && input.aspiReturn20d !== null) {
    relativeStrength = clamp((input.stockReturn20d - input.aspiReturn20d) * 2, -15, 15);
  }

  return clamp(trend + momentum + volume + relativeStrength, -100, 100);
}

// facts: the company-facts score, -1..+1 (lib/scoring/facts-score.ts).
export function quantScore(technical: number, news: number, marketMood: number, weights: ScoreWeights = DEFAULT_SCORE_WEIGHTS, facts = 0): number {
  const total = weights.technical * technical + weights.news * (news * 100) + weights.market * (marketMood * 100) + (weights.facts ?? 0) * (facts * 100);
  return clamp(total, -100, 100);
}

// maxAdjustment: the learned AI-nudge scale can widen the +-15 bound a little (up to MAX_SCALED_ADJUSTMENT).
export function finalScore(quant: number, llmAdjustment: number, maxAdjustment: number = MAX_LLM_ADJUSTMENT): number {
  const boundedAdjustment = clamp(llmAdjustment, -maxAdjustment, maxAdjustment);
  return clamp(quant + boundedAdjustment, -100, 100);
}

export function signalFromScore(score: number): Signal {
  if (score >= STRONG_THRESHOLD) return 'STRONG_BUY';
  if (score >= NORMAL_THRESHOLD) return 'BUY';
  if (score <= -STRONG_THRESHOLD) return 'STRONG_SELL';
  if (score <= -NORMAL_THRESHOLD) return 'SELL';
  return 'HOLD';
}

export const THIN_COVERAGE_ARTICLES = 2;
export const THIN_COVERAGE_CAP = 0.5;
const STALE_DATA_DAYS = 3;

export function confidence(score: number, coverage: number, articlesIn14Days: number, dataAgeDays: number): number {
  let value = 0.3 + (Math.abs(score) / 100) * 0.5 + Math.min(coverage, 4) * 0.05;
  if (dataAgeDays > STALE_DATA_DAYS) value -= 0.15;
  if (articlesIn14Days < THIN_COVERAGE_ARTICLES) value = Math.min(value, THIN_COVERAGE_CAP);
  return Math.round(clamp(value, 0.05, 0.95) * 100) / 100;
}

// Did the direction of the signal match what the price did? (Raw return; kept for reference.)
export function isHit(signal: string, returnPct: number | null): boolean | null {
  if (returnPct === null) return null;
  if (signal === 'BUY' || signal === 'STRONG_BUY') return returnPct > 0;
  if (signal === 'SELL' || signal === 'STRONG_SELL') return returnPct < 0;
  return Math.abs(returnPct) <= HOLD_BAND_PCT; // HOLD is right when the price stayed calm
}

export const HOLD_BAND_PCT = 3;

// Return beyond the market (ASPI) over the same days; the raw return when the ASPI figure is missing.
export function excessReturn(returnPct: number | null, benchmarkPct: number | null): number | null {
  if (returnPct === null) return null;
  if (benchmarkPct === null) return returnPct;
  return Math.round((returnPct - benchmarkPct) * 100) / 100;
}

// Graded against the market: BUY is right when the stock beat the ASPI, SELL when it lagged it,
// HOLD when it stayed within 3% of the ASPI. A rising market no longer makes every BUY look right.
export function gradeSignal(signal: string, returnPct: number | null, benchmarkPct: number | null): boolean | null {
  return isHit(signal, excessReturn(returnPct, benchmarkPct));
}
