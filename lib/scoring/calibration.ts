// Self-calibration: learn from how past signals actually turned out. Pure.
//
// 1. Weights: the score is technical x w1 + news x w2 + market mood x w3. Parts that have tracked the 5-day return
//    better get a bit more weight. Learned weights are blended with the defaults (never more than half learned) and
//    kept between 10% and 60%, so a lucky month cannot take over.
// 2. Confidence: if signals saying "70% sure" were right 50% of the time, later ones are shown closer to 50%.
import { MARKET_WEIGHT, NEWS_WEIGHT, ScoreWeights, TECHNICAL_WEIGHT } from './scores';

export type { ScoreWeights };

export const DEFAULT_WEIGHTS: ScoreWeights = { technical: TECHNICAL_WEIGHT, news: NEWS_WEIGHT, market: MARKET_WEIGHT };

export interface CalibrationSample {
  confidence: number | null;
  hit5d: boolean | null;
  return5dPct: number | null;
  technical: number | null; // -100..100
  news: number | null; // -1..1
  mood: number | null; // -1..1
}

export interface ConfidenceBucket {
  from: number;
  to: number;
  predicted: number; // average confidence shown
  actual: number; // share that was right
  cases: number;
}

export interface Calibration {
  weights: ScoreWeights;
  confidenceMap: ConfidenceBucket[];
  samples: number;
  notes: string[];
}

export const MIN_SAMPLES = 60; // fewer scored signals than this: keep the defaults
const MIN_BUCKET_CASES = 20;
const MAX_LEARNED_SHARE = 0.5;
const SHRINK_SAMPLES = 200; // at 200 samples, learned weights count for a third (200 / (200 + 400))
const MIN_WEIGHT = 0.1;
const MAX_WEIGHT = 0.6;
const BUCKET_EDGES = [0, 0.4, 0.6, 0.8, 1.01];
const CONFIDENCE_SHRINK = 50;
const MIN_CONFIDENCE = 0.05;
const MAX_CONFIDENCE = 0.95;

function correlation(xs: number[], ys: number[]): number {
  const count = xs.length;
  if (count < 3) return 0;
  const meanX = xs.reduce((sum, value) => sum + value, 0) / count;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / count;
  let covariance = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (let index = 0; index < count; index += 1) {
    covariance += (xs[index] - meanX) * (ys[index] - meanY);
    varianceX += (xs[index] - meanX) ** 2;
    varianceY += (ys[index] - meanY) ** 2;
  }
  if (varianceX === 0 || varianceY === 0) return 0;
  return covariance / Math.sqrt(varianceX * varianceY);
}

function normalise(weights: ScoreWeights): ScoreWeights {
  const total = weights.technical + weights.news + weights.market;
  return { technical: weights.technical / total, news: weights.news / total, market: weights.market / total };
}

function bounded(weights: ScoreWeights): ScoreWeights {
  // Clamp then renormalise twice: one pass can push another weight past a bound.
  let current = normalise(weights);
  for (let pass = 0; pass < 2; pass += 1) {
    current = normalise({
      technical: Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, current.technical)),
      news: Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, current.news)),
      market: Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, current.market)),
    });
  }
  return current;
}

export function learnWeights(samples: CalibrationSample[]): ScoreWeights {
  const usable = samples.filter((sample) => sample.return5dPct !== null && sample.technical !== null && sample.news !== null && sample.mood !== null);
  if (usable.length < MIN_SAMPLES) return DEFAULT_WEIGHTS;
  const returns = usable.map((sample) => sample.return5dPct as number);
  const strength = {
    technical: Math.max(0, correlation(usable.map((sample) => sample.technical as number), returns)),
    news: Math.max(0, correlation(usable.map((sample) => sample.news as number), returns)),
    market: Math.max(0, correlation(usable.map((sample) => sample.mood as number), returns)),
  };
  const total = strength.technical + strength.news + strength.market;
  if (total === 0) return DEFAULT_WEIGHTS; // nothing has predicted anything yet
  const learned = normalise(strength);
  const share = Math.min(MAX_LEARNED_SHARE, usable.length / (usable.length + 2 * SHRINK_SAMPLES));
  return bounded({
    technical: DEFAULT_WEIGHTS.technical * (1 - share) + learned.technical * share,
    news: DEFAULT_WEIGHTS.news * (1 - share) + learned.news * share,
    market: DEFAULT_WEIGHTS.market * (1 - share) + learned.market * share,
  });
}

export function confidenceBuckets(samples: CalibrationSample[]): ConfidenceBucket[] {
  const buckets: ConfidenceBucket[] = [];
  for (let index = 0; index < BUCKET_EDGES.length - 1; index += 1) {
    const from = BUCKET_EDGES[index];
    const to = BUCKET_EDGES[index + 1];
    const inBucket = samples.filter((sample) => sample.confidence !== null && sample.hit5d !== null && sample.confidence >= from && sample.confidence < to);
    if (inBucket.length === 0) continue;
    buckets.push({
      from,
      to: Math.min(to, 1),
      predicted: inBucket.reduce((sum, sample) => sum + (sample.confidence as number), 0) / inBucket.length,
      actual: inBucket.filter((sample) => sample.hit5d).length / inBucket.length,
      cases: inBucket.length,
    });
  }
  return buckets;
}

// Moves a raw confidence toward how often signals in its band were actually right (more cases, more trust).
export function calibrateConfidence(raw: number, buckets: ConfidenceBucket[]): number {
  const bucket = buckets.find((candidate) => raw >= candidate.from && raw < candidate.to + (candidate.to >= 1 ? 0.01 : 0));
  if (!bucket || bucket.cases < MIN_BUCKET_CASES) return raw;
  const trust = bucket.cases / (bucket.cases + CONFIDENCE_SHRINK);
  const adjusted = raw + (bucket.actual - bucket.predicted) * trust;
  return Math.round(Math.min(MAX_CONFIDENCE, Math.max(MIN_CONFIDENCE, adjusted)) * 100) / 100;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function buildCalibration(samples: CalibrationSample[]): Calibration {
  const weights = learnWeights(samples);
  const confidenceMap = confidenceBuckets(samples);
  const notes: string[] = [];
  if (samples.length < MIN_SAMPLES) {
    notes.push(`Only ${samples.length} scored signals so far: the default weights are used until there are ${MIN_SAMPLES}.`);
  } else {
    notes.push(`Weights now: chart ${percent(weights.technical)}, news ${percent(weights.news)}, market mood ${percent(weights.market)} (defaults ${percent(DEFAULT_WEIGHTS.technical)} / ${percent(DEFAULT_WEIGHTS.news)} / ${percent(DEFAULT_WEIGHTS.market)}).`);
  }
  for (const bucket of confidenceMap) {
    if (bucket.cases < MIN_BUCKET_CASES) continue;
    const gap = bucket.actual - bucket.predicted;
    if (Math.abs(gap) < 0.05) continue;
    const direction = gap < 0 ? 'too sure' : 'too modest';
    notes.push(`Signals shown at about ${percent(bucket.predicted)} sure were right ${percent(bucket.actual)} of the time (${bucket.cases} cases): they were ${direction}, so new ones are adjusted.`);
  }
  return { weights, confidenceMap, samples: samples.length, notes };
}
