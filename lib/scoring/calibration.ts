// Self-calibration: learn from how past signals actually turned out. Pure.
//
// 1. Weights: the score is technical x w1 + news x w2 + market mood x w3 + company facts x w4. Parts that have tracked the 5-day return
//    better get a bit more weight. Learned weights are blended with the defaults (never more than half learned) and
//    kept between 10% and 60%, so a lucky month cannot take over.
// 2. Confidence: if signals saying "70% sure" were right 50% of the time, later ones are shown closer to 50%.
// 3. AI nudge: does the LLM's +-15 adjustment point the right way? If it tracks the return beyond the ASPI it keeps
//    (or grows to 1.5x) its size; if it is noise it shrinks toward 0. Measured per OpenRouter model, and the models
//    whose nudge helped most are tried first next time.
// 4. Thresholds: the BUY level is the lowest score at which past BUYs beat the ASPI clearly more often than not
//    (55%+, 30+ cases, and the signals just past it at least half the time); if none did, BUY needs a higher score. Same for SELL. Pulled toward the default 20 until there
//    are many cases, and kept between 10 and 40 (STRONG = level + 30).
// "Right" everywhere means against the market: the 5-day return minus the ASPI's 5-day return.
import { DEFAULT_SCORE_WEIGHTS, DEFAULT_THRESHOLDS, HOLD_BAND_PCT, isHit, MAX_NUDGE_SCALE, NORMAL_THRESHOLD, ScoreWeights, SignalThresholds, signalFromScore } from './scores';

export type { ScoreWeights };

export const DEFAULT_WEIGHTS: ScoreWeights = DEFAULT_SCORE_WEIGHTS;

export interface CalibrationSample {
  confidence: number | null;
  hit5d: boolean | null;
  return5dPct: number | null; // beyond the ASPI (excess return)
  technical: number | null; // -100..100
  news: number | null; // -1..1
  mood: number | null; // -1..1
  facts?: number | null; // -1..1, company facts (newer signals only)
  // For the AI nudge (missing on old rows -> the sample is skipped there).
  quant?: number | null; // the formula score before the AI nudge
  llmAdjustment?: number | null; // the nudge the LLM asked for, before any scaling
  model?: string | null; // null or 'quant-only' when no LLM answered
  holdBand?: number | null; // how calm a HOLD had to stay (the stock's volatility); 3% when missing
  final?: number | null; // the final score the signal came from (formula + applied nudge)
  date?: string | null; // analysis date (YYYY-MM-DD), for the out-of-sample check
}

export interface ThresholdCalibration extends SignalThresholds {
  buyCases: number; // signals scored at or above the learned BUY level
  buyHitRate: number | null; // share of them that beat the ASPI
  sellCases: number;
  sellHitRate: number | null; // share that did worse than the ASPI
}

export const DEFAULT_THRESHOLD_CALIBRATION: ThresholdCalibration = {
  ...DEFAULT_THRESHOLDS,
  buyCases: 0,
  buyHitRate: null,
  sellCases: 0,
  sellHitRate: null,
};

export interface ModelNudgeStats {
  model: string;
  cases: number;
  correlation: number; // nudge vs return beyond the ASPI
  formulaHitRate: number; // signal from the formula score alone
  finalHitRate: number; // signal after the nudge
  scale: number; // nudge multiplier used for this model
}

export interface NudgeCalibration {
  scale: number; // multiplier for models without enough cases of their own
  cases: number;
  correlation: number;
  formulaHitRate: number | null;
  finalHitRate: number | null;
  models: ModelNudgeStats[]; // best first
  preferredModels: string[]; // nudge helped: try these first
  avoidModels: string[]; // nudge clearly hurt: skip when others are free
}

export const DEFAULT_NUDGE: NudgeCalibration = {
  scale: 1,
  cases: 0,
  correlation: 0,
  formulaHitRate: null,
  finalHitRate: null,
  models: [],
  preferredModels: [],
  avoidModels: [],
};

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
  nudge: NudgeCalibration;
  thresholds: ThresholdCalibration;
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
export const QUANT_ONLY_MODEL = 'quant-only';
const GOOD_NUDGE_CORRELATION = 0.05; // a 5-day correlation this high is useful: full-size nudge
const NUDGE_SHRINK_SAMPLES = 100; // at 100 cases the measured scale counts for half
export const MIN_MODEL_CASES = 30; // fewer cases for one model: it uses the overall scale and is not ranked
const AVOID_LIFT = -0.03; // a model whose nudge cost 3+ points of hit rate is skipped when others are free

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

const PARTS = ['technical', 'news', 'market', 'facts'] as const;
type Part = (typeof PARTS)[number];

function mapParts(build: (part: Part) => number): ScoreWeights {
  return { technical: build('technical'), news: build('news'), market: build('market'), facts: build('facts') };
}

function normalise(weights: ScoreWeights): ScoreWeights {
  const total = PARTS.reduce((sum, part) => sum + weights[part], 0);
  return mapParts((part) => weights[part] / total);
}

function bounded(weights: ScoreWeights): ScoreWeights {
  // Clamp then renormalise twice: one pass can push another weight past a bound.
  let current = normalise(weights);
  for (let pass = 0; pass < 2; pass += 1) {
    current = normalise(mapParts((part) => Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, current[part]))));
  }
  return current;
}

function partValue(sample: CalibrationSample, part: Part): number | null {
  if (part === 'market') return sample.mood;
  if (part === 'facts') return sample.facts ?? null;
  return sample[part];
}

// Each part is learned from the signals that recorded it (company facts only exist on newer ones). A part with fewer
// than MIN_SAMPLES keeps its default weight; the parts that can be measured share the rest by how well they tracked returns.
export function learnWeights(samples: CalibrationSample[]): ScoreWeights {
  const withReturn = samples.filter((sample) => sample.return5dPct !== null);
  const strength = new Map<Part, { value: number; cases: number }>();
  for (const part of PARTS) {
    const rows = withReturn.filter((sample) => partValue(sample, part) !== null);
    if (rows.length < MIN_SAMPLES) continue;
    const value = Math.max(0, correlation(rows.map((sample) => partValue(sample, part) as number), rows.map((sample) => sample.return5dPct as number)));
    strength.set(part, { value, cases: rows.length });
  }
  if (strength.size === 0) return DEFAULT_WEIGHTS;
  const totalStrength = Array.from(strength.values()).reduce((sum, entry) => sum + entry.value, 0);
  if (totalStrength === 0) return DEFAULT_WEIGHTS; // nothing has predicted anything yet
  const measuredDefaultShare = Array.from(strength.keys()).reduce((sum, part) => sum + DEFAULT_WEIGHTS[part], 0);
  const cases = Math.max(...Array.from(strength.values()).map((entry) => entry.cases));
  const share = Math.min(MAX_LEARNED_SHARE, cases / (cases + 2 * SHRINK_SAMPLES));
  return bounded(
    mapParts((part) => {
      const entry = strength.get(part);
      if (!entry) return DEFAULT_WEIGHTS[part];
      const learned = (entry.value / totalStrength) * measuredDefaultShare;
      return DEFAULT_WEIGHTS[part] * (1 - share) + learned * share;
    }),
  );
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

interface NudgeSample {
  quant: number;
  adjustment: number;
  excess: number;
  model: string;
  holdBand: number;
}

function nudgeSamples(samples: CalibrationSample[]): NudgeSample[] {
  const usable: NudgeSample[] = [];
  for (const sample of samples) {
    if (sample.return5dPct === null || sample.quant == null || sample.llmAdjustment == null) continue;
    if (!sample.model || sample.model === QUANT_ONLY_MODEL) continue;
    usable.push({ quant: sample.quant, adjustment: sample.llmAdjustment, excess: sample.return5dPct, model: sample.model, holdBand: sample.holdBand ?? HOLD_BAND_PCT });
  }
  return usable;
}

// Positive correlation -> keep or grow the nudge; none or negative -> shrink it toward 0. Few cases -> stay near 1.
export function nudgeScale(correlation: number, cases: number): number {
  if (cases < MIN_SAMPLES) return 1;
  const measured = Math.min(MAX_NUDGE_SCALE, Math.max(0, correlation / GOOD_NUDGE_CORRELATION));
  const trust = cases / (cases + NUDGE_SHRINK_SAMPLES);
  return Math.round((1 + (measured - 1) * trust) * 100) / 100;
}

function hitRate(rows: NudgeSample[], scoreOf: (row: NudgeSample) => number): number {
  const graded = rows.map((row) => isHit(signalFromScore(scoreOf(row)), row.excess, row.holdBand));
  return graded.filter(Boolean).length / rows.length;
}

// Formula alone vs formula + nudge, overall and per model.
export function learnNudge(samples: CalibrationSample[]): NudgeCalibration {
  const usable = nudgeSamples(samples);
  if (usable.length === 0) return DEFAULT_NUDGE;
  const overallCorrelation = correlation(usable.map((row) => row.adjustment), usable.map((row) => row.excess));
  const scale = nudgeScale(overallCorrelation, usable.length);

  const byModel = new Map<string, NudgeSample[]>();
  for (const row of usable) byModel.set(row.model, [...(byModel.get(row.model) ?? []), row]);
  const models: ModelNudgeStats[] = [];
  for (const [model, rows] of byModel) {
    const modelCorrelation = correlation(rows.map((row) => row.adjustment), rows.map((row) => row.excess));
    models.push({
      model,
      cases: rows.length,
      correlation: Math.round(modelCorrelation * 1000) / 1000,
      formulaHitRate: hitRate(rows, (row) => row.quant),
      finalHitRate: hitRate(rows, (row) => row.quant + row.adjustment),
      scale: rows.length >= MIN_SAMPLES ? nudgeScale(modelCorrelation, rows.length) : scale,
    });
  }
  const lift = (stats: ModelNudgeStats) => stats.finalHitRate - stats.formulaHitRate;
  const ranked = models.filter((stats) => stats.cases >= MIN_MODEL_CASES).sort((a, b) => lift(b) - lift(a) || b.correlation - a.correlation);
  models.sort((a, b) => {
    const aRanked = a.cases >= MIN_MODEL_CASES ? 0 : 1;
    const bRanked = b.cases >= MIN_MODEL_CASES ? 0 : 1;
    return aRanked - bRanked || lift(b) - lift(a) || b.cases - a.cases;
  });

  return {
    scale,
    cases: usable.length,
    correlation: Math.round(overallCorrelation * 1000) / 1000,
    formulaHitRate: hitRate(usable, (row) => row.quant),
    finalHitRate: hitRate(usable, (row) => row.quant + row.adjustment),
    models,
    preferredModels: ranked.filter((stats) => lift(stats) > 0 && stats.correlation > 0).map((stats) => stats.model),
    avoidModels: ranked.filter((stats) => lift(stats) <= AVOID_LIFT).map((stats) => stats.model),
  };
}

// The nudge multiplier for one model: its own when it has enough cases, else the overall one.
export function scaleForModel(nudge: NudgeCalibration | undefined, model: string): number {
  if (!nudge) return 1;
  const own = nudge.models.find((stats) => stats.model === model);
  return own && own.cases >= MIN_SAMPLES ? own.scale : nudge.scale;
}

const THRESHOLD_CANDIDATES = [10, 15, 20, 25, 30, 35, 40];
const MIN_THRESHOLD = 10;
const MAX_THRESHOLD = 40;
const STRONG_GAP = 30;
const MIN_SIDE_CASES = 30; // signals at or beyond a level before its hit rate counts
const TARGET_HIT_RATE = 0.55;
const THRESHOLD_SHRINK_SAMPLES = 200;
const BAND_WIDTH = 10;
const MIN_BAND_CASES = 20;
const MIN_BAND_HIT_RATE = 0.5;

interface SideResult {
  level: number;
  cases: number;
  hitRate: number | null;
  evidence: number; // signals on this side of the lowest candidate (how much data the choice rests on)
}

// scored: [how far the score went this side (positive), did the stock go this way vs the ASPI]
function learnSide(scored: [number, boolean][]): SideResult {
  const evidence = scored.filter(([score]) => score >= THRESHOLD_CANDIDATES[0]).length;
  const at = (level: number) => {
    const rows = scored.filter(([score]) => score >= level);
    return { cases: rows.length, hitRate: rows.length > 0 ? rows.filter(([, right]) => right).length / rows.length : null };
  };
  if (evidence < MIN_SIDE_CASES) return { level: NORMAL_THRESHOLD, ...at(NORMAL_THRESHOLD), evidence };
  // The signals just past a level (the next 10 points) must not lose to the market, or strong signals further up
  // would carry weak ones in the overall rate.
  const band = (level: number) => {
    const rows = scored.filter(([score]) => score >= level && score < level + BAND_WIDTH);
    return { cases: rows.length, hitRate: rows.length > 0 ? rows.filter(([, right]) => right).length / rows.length : null };
  };
  let chosen = MAX_THRESHOLD; // no level worked: ask for the strongest evidence
  for (const level of THRESHOLD_CANDIDATES) {
    const stats = at(level);
    const edge = band(level);
    const edgeOk = edge.cases < MIN_BAND_CASES || (edge.hitRate ?? 0) >= MIN_BAND_HIT_RATE;
    if (stats.cases >= MIN_SIDE_CASES && (stats.hitRate ?? 0) >= TARGET_HIT_RATE && edgeOk) {
      chosen = level;
      break;
    }
  }
  const trust = evidence / (evidence + THRESHOLD_SHRINK_SAMPLES);
  const level = Math.round(Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, NORMAL_THRESHOLD + (chosen - NORMAL_THRESHOLD) * trust)));
  return { level, ...at(level), evidence };
}

export function learnThresholds(samples: CalibrationSample[]): ThresholdCalibration {
  const scored = samples.filter((sample) => sample.return5dPct !== null && sample.final != null) as (CalibrationSample & { final: number; return5dPct: number })[];
  const buy = learnSide(scored.filter((sample) => sample.final > 0).map((sample) => [sample.final, sample.return5dPct > 0]));
  const sell = learnSide(scored.filter((sample) => sample.final < 0).map((sample) => [-sample.final, sample.return5dPct < 0]));
  return {
    buy: buy.level,
    strongBuy: buy.level + STRONG_GAP,
    sell: sell.level,
    strongSell: sell.level + STRONG_GAP,
    buyCases: buy.cases,
    buyHitRate: buy.hitRate,
    sellCases: sell.cases,
    sellHitRate: sell.hitRate,
  };
}

export function thresholdsChanged(thresholds: SignalThresholds): boolean {
  return thresholds.buy !== DEFAULT_THRESHOLDS.buy || thresholds.sell !== DEFAULT_THRESHOLDS.sell;
}

export function buildCalibration(samples: CalibrationSample[]): Calibration {
  const weights = learnWeights(samples);
  const confidenceMap = confidenceBuckets(samples);
  const nudge = learnNudge(samples);
  const thresholds = learnThresholds(samples);
  const notes: string[] = [];
  if (samples.length < MIN_SAMPLES) {
    notes.push(`Only ${samples.length} scored signals so far: the default weights are used until there are ${MIN_SAMPLES}.`);
  } else {
    notes.push(
      `Weights now: chart ${percent(weights.technical)}, news ${percent(weights.news)}, market mood ${percent(weights.market)}, company facts ${percent(weights.facts)} (defaults ${percent(DEFAULT_WEIGHTS.technical)} / ${percent(DEFAULT_WEIGHTS.news)} / ${percent(DEFAULT_WEIGHTS.market)} / ${percent(DEFAULT_WEIGHTS.facts)}).`,
    );
  }
  for (const bucket of confidenceMap) {
    if (bucket.cases < MIN_BUCKET_CASES) continue;
    const gap = bucket.actual - bucket.predicted;
    if (Math.abs(gap) < 0.05) continue;
    const direction = gap < 0 ? 'too sure' : 'too modest';
    notes.push(`Signals shown at about ${percent(bucket.predicted)} sure were right ${percent(bucket.actual)} of the time (${bucket.cases} cases): they were ${direction}, so new ones are adjusted.`);
  }
  if (nudge.cases >= MIN_SAMPLES && nudge.formulaHitRate !== null && nudge.finalHitRate !== null) {
    const verdict = nudge.finalHitRate > nudge.formulaHitRate ? 'helped' : nudge.finalHitRate < nudge.formulaHitRate ? 'hurt' : 'made no difference';
    notes.push(
      `The AI nudge ${verdict}: the formula alone was right ${percent(nudge.formulaHitRate)} of the time, with the nudge ${percent(nudge.finalHitRate)} (${nudge.cases} cases). New nudges are scaled x${nudge.scale}.`,
    );
  } else if (nudge.cases > 0) {
    notes.push(`The AI nudge is measured from ${MIN_SAMPLES} scored AI signals (${nudge.cases} so far); until then it is used at full size.`);
  }
  if (thresholdsChanged(thresholds)) {
    notes.push(
      `Signal levels moved: BUY from +${thresholds.buy} (past BUYs there beat the ASPI ${thresholds.buyHitRate === null ? '-' : percent(thresholds.buyHitRate)} of the time, ${thresholds.buyCases} cases), SELL from -${thresholds.sell} (${thresholds.sellHitRate === null ? '-' : percent(thresholds.sellHitRate)}, ${thresholds.sellCases} cases). Defaults are +-${NORMAL_THRESHOLD}.`,
    );
  }
  return { weights, confidenceMap, nudge, thresholds, samples: samples.length, notes };
}
