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

// Score levels for each signal (sell side as positive numbers: sell 20 means a score of -20 or lower).
// The self-calibration can move them (lib/scoring/calibration.ts learnThresholds); these are the defaults.
export interface SignalThresholds {
  buy: number;
  strongBuy: number;
  sell: number;
  strongSell: number;
}

export const DEFAULT_THRESHOLDS: SignalThresholds = { buy: NORMAL_THRESHOLD, strongBuy: STRONG_THRESHOLD, sell: NORMAL_THRESHOLD, strongSell: STRONG_THRESHOLD };

export function signalFromScore(score: number, thresholds: SignalThresholds = DEFAULT_THRESHOLDS): Signal {
  if (score >= thresholds.strongBuy) return 'STRONG_BUY';
  if (score >= thresholds.buy) return 'BUY';
  if (score <= -thresholds.strongSell) return 'STRONG_SELL';
  if (score <= -thresholds.sell) return 'SELL';
  return 'HOLD';
}

// Thresholds saved in an analysis snapshot or calibration row, or the defaults when missing or malformed.
export function readThresholds(value: unknown): SignalThresholds {
  const candidate = value as Partial<SignalThresholds> | null | undefined;
  if (!candidate) return DEFAULT_THRESHOLDS;
  const keys: (keyof SignalThresholds)[] = ['buy', 'strongBuy', 'sell', 'strongSell'];
  return keys.every((key) => typeof candidate[key] === 'number' && Number.isFinite(candidate[key])) ? (candidate as SignalThresholds) : DEFAULT_THRESHOLDS;
}

export const THIN_COVERAGE_ARTICLES = 2;
export const THIN_COVERAGE_CAP = 0.5;
const STALE_DATA_DAYS = 3;

// Thinly traded stocks: a few trades move the price, so chart and news signals mean less. Rs traded per day (20-day average).
export const THIN_TRADING_RS = 1_000_000;
export const LIGHT_TRADING_RS = 5_000_000;
export const THIN_TRADING_CAP = 0.4;
export const LIGHT_TRADING_CAP = 0.55;

export function liquidityCap(avgTurnoverRs: number | null): number | null {
  if (avgTurnoverRs === null) return null;
  if (avgTurnoverRs < THIN_TRADING_RS) return THIN_TRADING_CAP;
  if (avgTurnoverRs < LIGHT_TRADING_RS) return LIGHT_TRADING_CAP;
  return null;
}

// The hard limits on confidence (thin news, thin trading). Applied again after calibration, so the calibrated
// value can never show more than the explanation says it is capped at.
export function confidenceCeiling(articlesIn14Days: number, avgTurnoverRs: number | null = null): number {
  let ceiling = 1;
  if (articlesIn14Days < THIN_COVERAGE_ARTICLES) ceiling = Math.min(ceiling, THIN_COVERAGE_CAP);
  const cap = liquidityCap(avgTurnoverRs);
  if (cap !== null) ceiling = Math.min(ceiling, cap);
  return ceiling;
}

export function confidence(score: number, coverage: number, articlesIn14Days: number, dataAgeDays: number, avgTurnoverRs: number | null = null): number {
  let value = 0.3 + (Math.abs(score) / 100) * 0.5 + Math.min(coverage, 4) * 0.05;
  if (dataAgeDays > STALE_DATA_DAYS) value -= 0.15;
  if (articlesIn14Days < THIN_COVERAGE_ARTICLES) value = Math.min(value, THIN_COVERAGE_CAP);
  const cap = liquidityCap(avgTurnoverRs);
  if (cap !== null) value = Math.min(value, cap);
  return Math.round(clamp(value, 0.05, 0.95) * 100) / 100;
}

export const HOLD_BAND_PCT = 3; // used when the stock's volatility is unknown
const MIN_HOLD_BAND_PCT = 2;
const MAX_HOLD_BAND_PCT = 10;
const HOLD_BAND_ATR_SHARE = 0.6; // about half a typical move over the horizon counts as "stayed calm"

// How far a HOLD may drift from the ASPI and still count as right, from the stock's own daily range (ATR as % of price).
// A calm bank stock gets about +-2%, a jumpy small cap up to +-10%. Moves grow with the square root of the days.
export function holdBandPct(atr14: number | null, close: number | null, tradingDays: number): number {
  if (atr14 === null || close === null || close <= 0 || atr14 <= 0) return HOLD_BAND_PCT;
  const dailyRangePct = (atr14 / close) * 100;
  const band = dailyRangePct * Math.sqrt(tradingDays) * HOLD_BAND_ATR_SHARE;
  return Math.round(Math.min(MAX_HOLD_BAND_PCT, Math.max(MIN_HOLD_BAND_PCT, band)) * 10) / 10;
}

// Did the direction of the signal match the return? holdBand: how calm a HOLD had to stay.
export function isHit(signal: string, returnPct: number | null, holdBand: number = HOLD_BAND_PCT): boolean | null {
  if (returnPct === null) return null;
  if (signal === 'BUY' || signal === 'STRONG_BUY') return returnPct > 0;
  if (signal === 'SELL' || signal === 'STRONG_SELL') return returnPct < 0;
  return Math.abs(returnPct) <= holdBand; // HOLD is right when the price stayed calm
}

// Return beyond the market (ASPI) over the same days; the raw return when the ASPI figure is missing.
export function excessReturn(returnPct: number | null, benchmarkPct: number | null): number | null {
  if (returnPct === null) return null;
  if (benchmarkPct === null) return returnPct;
  return Math.round((returnPct - benchmarkPct) * 100) / 100;
}

// Graded against the market: BUY is right when the stock beat the ASPI, SELL when it lagged it,
// HOLD when it stayed close to the ASPI (a band set by the stock's own volatility). A rising market no longer makes every BUY look right.
// holdBand: from holdBandPct (the stock's volatility); 3% when unknown.
export function gradeSignal(signal: string, returnPct: number | null, benchmarkPct: number | null, holdBand: number = HOLD_BAND_PCT): boolean | null {
  return isHit(signal, excessReturn(returnPct, benchmarkPct), holdBand);
}
