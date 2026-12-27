// Self-calibration: learn from how past signals actually turned out. Pure.
//
// 1. Weights: the score is technical x w1 + news x w2 + market mood x w3 + company facts x w4. Parts that added more to
//    predicting the 5-day return (all fitted together, recent signals counting more) get a bit more weight, but only
//    after the learned weights did at least as well as the defaults on newer signals they had not seen (proveWeights). Learned weights are blended with the defaults (never more than half learned) and
//    kept between 10% and 60%, so a lucky month cannot take over.
// 2. Confidence: if signals saying "70% sure" were right 50% of the time, later ones are shown closer to 50%.
// 3. AI nudge: does the LLM's +-15 adjustment point the right way? If it tracks the return beyond the ASPI it keeps
//    (or grows to 1.5x) its size; if it is noise it shrinks toward 0. Measured per OpenRouter model, and the models
//    whose nudge helped most are tried first next time.
// 4. Thresholds: the BUY level is the lowest score at which past BUYs beat the ASPI clearly more often than not
//    (55%+, 30+ cases, and the signals just past it at least half the time); if none did, BUY needs a higher score. Same for SELL. Pulled toward the default 20 until there
//    are many cases, and kept between 10 and 40 (STRONG = level + 30).
// Trust grows with separate cases, not rows: daily signals on one stock have overlapping results (lib/scoring/evidence.ts).
// "Right" everywhere means against the market: the 5-day return minus the ASPI's 5-day return.
import { independentCases, splitByDate } from './evidence';
import { DEFAULT_SCORE_WEIGHTS, DEFAULT_THRESHOLDS, HOLD_BAND_PCT, isHit, MAX_NUDGE_SCALE, NORMAL_THRESHOLD, quantScore, ScoreWeights, SignalThresholds, signalFromScore } from './scores';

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
  stockId?: number | null; // with the date: tells overlapping results apart (lib/scoring/evidence.ts)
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
  separateCases?: number;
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
  separateCases?: number; // without overlapping results; missing on maps saved before this was measured
}

export interface Calibration {
  weights: ScoreWeights;
  confidenceMap: ConfidenceBucket[];
  nudge: NudgeCalibration;
  thresholds: ThresholdCalibration;
  samples: number;
  notes: string[];
}

export const MIN_SAMPLES = 60; // fewer separate cases than this: keep the defaults
const MIN_BUCKET_CASES = 20;
const MAX_LEARNED_SHARE = 0.5;
const SHRINK_SAMPLES = 200; // at 200 separate cases, clear results count for half
const MIN_WEIGHT = 0.1;
const MAX_WEIGHT = 0.6;
const BOUND_PASSES = 50;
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
  // Clamp then renormalise until it settles: one pass can push another weight past a bound.
  let current = normalise(weights);
  for (let pass = 0; pass < BOUND_PASSES; pass += 1) {
    current = normalise(mapParts((part) => Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, current[part]))));
  }
  return current;
}

function partValue(sample: CalibrationSample, part: Part): number | null {
  if (part === 'market') return sample.mood;
  if (part === 'facts') return sample.facts ?? null;
  return sample[part];
}

const HALF_LIFE_DAYS = 120; // a signal this much older than the newest one counts half
const MAX_MOVE_PCT = 15; // bigger moves count as this much, so one takeover or rumour can't set the weights
const RIDGE = 0.1; // keeps the fit steady when two parts say nearly the same thing

function clippedReturn(sample: CalibrationSample): number {
  return Math.min(MAX_MOVE_PCT, Math.max(-MAX_MOVE_PCT, sample.return5dPct as number));
}

function recencyWeights(samples: CalibrationSample[]): number[] {
  const newest = samples.reduce((latest, sample) => (sample.date && sample.date > latest ? sample.date : latest), '');
  return samples.map((sample) => (sample.date ? 0.5 ** ((Date.parse(newest) - Date.parse(sample.date)) / 86_400_000 / HALF_LIFE_DAYS) : 1));
}

// Solves a small linear system (at most 4 x 4) by elimination. RIDGE on the diagonal means it always has a solution.
function solve(matrix: number[][], target: number[]): number[] {
  const rows = matrix.map((row, index) => [...row, target[index]]);
  const size = rows.length;
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = rows[row][column] / rows[column][column];
      for (let cell = column; cell <= size; cell += 1) rows[row][cell] -= factor * rows[column][cell];
    }
  }
  return rows.map((row, index) => row[size] / row[index]);
}

// How much each part adds on its own, fitted together. Measured one by one, two parts that move together (good news
// and a rising chart) would both get credit for the same move. A part that points the wrong way gets 0.
function partStrengths(samples: CalibrationSample[], parts: Part[]): Map<Part, number> {
  const weights = recencyWeights(samples);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  // Standard scores; a value that was not recorded counts as average (0).
  const standardise = (values: (number | null)[]): number[] => {
    let known = 0;
    let mean = 0;
    values.forEach((value, index) => {
      if (value === null) return;
      known += weights[index];
      mean += weights[index] * value;
    });
    mean /= known || 1;
    const variance = values.reduce((sum: number, value, index) => (value === null ? sum : sum + weights[index] * (value - mean) ** 2), 0) / (known || 1);
    const spread = Math.sqrt(variance);
    return values.map((value) => (value === null || spread < 1e-9 ? 0 : (value - mean) / spread));
  };
  const product = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + weights[index] * value * b[index], 0) / totalWeight;
  const columns = new Map(parts.map((part) => [part, standardise(samples.map((sample) => partValue(sample, part)))]));
  const returns = standardise(samples.map(clippedReturn));

  let active = [...parts];
  while (active.length > 0) {
    const fitted = solve(
      active.map((a, row) => active.map((b, column) => product(columns.get(a)!, columns.get(b)!) + (row === column ? RIDGE : 0))),
      active.map((part) => product(columns.get(part)!, returns)),
    );
    const worst = fitted.indexOf(Math.min(...fitted));
    if (fitted[worst] >= 0) return new Map(parts.map((part) => [part, active.includes(part) ? fitted[active.indexOf(part)] : 0]));
    active = active.filter((_, index) => index !== worst);
  }
  return new Map(parts.map((part) => [part, 0]));
}

// Each part is learned from the signals that recorded it (company facts only exist on newer ones). A part with fewer
// than MIN_SAMPLES separate cases keeps its default weight; the parts that can be measured share the rest by how much
// each one added.
export function learnWeights(samples: CalibrationSample[]): ScoreWeights {
  const withReturn = samples.filter((sample) => sample.return5dPct !== null);
  const evidence = new Map<Part, number>();
  for (const part of PARTS) {
    const cases = independentCases(withReturn.filter((sample) => partValue(sample, part) !== null));
    if (cases >= MIN_SAMPLES) evidence.set(part, cases);
  }
  if (evidence.size === 0) return DEFAULT_WEIGHTS;
  const strength = partStrengths(withReturn, Array.from(evidence.keys()));
  const totalStrength = Array.from(strength.values()).reduce((sum, value) => sum + value, 0);
  if (totalStrength < 1e-9) return DEFAULT_WEIGHTS; // nothing has predicted anything yet
  const measuredDefaultShare = Array.from(evidence.keys()).reduce((sum, part) => sum + DEFAULT_WEIGHTS[part], 0);
  const cases = Math.max(...evidence.values());
  // Luck alone gives each part a strength of about 1 / sqrt(cases). `luck` is a strength spread like the default weights:
  // it outweighs results no better than chance, so they hardly move anything, and fades quickly once results are clear.
  const luck = evidence.size / (cases * totalStrength);
  const share = Math.min(MAX_LEARNED_SHARE, cases / (cases + SHRINK_SAMPLES));
  return bounded(
    mapParts((part) => {
      const value = strength.get(part);
      if (value === undefined) return DEFAULT_WEIGHTS[part];
      const learned = (value * measuredDefaultShare + luck * DEFAULT_WEIGHTS[part]) / (totalStrength + luck);
      return DEFAULT_WEIGHTS[part] * (1 - share) + learned * share;
    }),
  );
}

export type WeightProof = 'too_early' | 'passed' | 'failed';

const PROOF_TRAIN_SHARE = 0.7;
const MIN_PROOF_CASES = 30; // separate cases in the newest part

// Learned weights have to earn their place: learn from the older signals, then check on the newest ones that the
// score lines up with the return beyond the ASPI at least as well as with the default weights.
export function proveWeights(samples: CalibrationSample[]): WeightProof {
  const complete = samples.filter((sample) => sample.return5dPct !== null && sample.technical !== null && sample.news !== null && sample.mood !== null);
  const { train, test } = splitByDate(complete, PROOF_TRAIN_SHARE);
  if (independentCases(train) < MIN_SAMPLES || independentCases(test) < MIN_PROOF_CASES) return 'too_early';
  const learned = learnWeights(train);
  const fit = (weights: ScoreWeights) =>
    correlation(
      test.map((sample) => quantScore(sample.technical as number, sample.news as number, sample.mood as number, weights, sample.facts ?? 0)),
      test.map(clippedReturn),
    );
  return fit(learned) >= fit(DEFAULT_WEIGHTS) ? 'passed' : 'failed';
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
      separateCases: independentCases(inBucket),
    });
  }
  return buckets;
}

// Moves a raw confidence toward how often signals in its band were actually right (more cases, more trust).
export function calibrateConfidence(raw: number, buckets: ConfidenceBucket[]): number {
  const bucket = buckets.find((candidate) => raw >= candidate.from && raw < candidate.to + (candidate.to >= 1 ? 0.01 : 0));
  if (!bucket) return raw;
  const cases = bucket.separateCases ?? bucket.cases;
  if (cases < MIN_BUCKET_CASES) return raw;
  const trust = cases / (cases + CONFIDENCE_SHRINK);
  const adjusted = raw + (bucket.actual - bucket.predicted) * trust;
  return Math.round(Math.min(MAX_CONFIDENCE, Math.max(MIN_CONFIDENCE, adjusted)) * 100) / 100;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

interface NudgeSample {
  stockId: number | null;
  date: string | null;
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
    usable.push({ stockId: sample.stockId ?? null, date: sample.date ?? null, quant: sample.quant, adjustment: sample.llmAdjustment, excess: clippedReturn(sample), model: sample.model, holdBand: sample.holdBand ?? HOLD_BAND_PCT });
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

function evidenceOf(stats: { cases: number; separateCases?: number }): number {
  return stats.separateCases ?? stats.cases;
}

// Formula alone vs formula + nudge, overall and per model.
export function learnNudge(samples: CalibrationSample[]): NudgeCalibration {
  const usable = nudgeSamples(samples);
  if (usable.length === 0) return DEFAULT_NUDGE;
  const overallCorrelation = correlation(usable.map((row) => row.adjustment), usable.map((row) => row.excess));
  const scale = nudgeScale(overallCorrelation, independentCases(usable));

  const byModel = new Map<string, NudgeSample[]>();
  for (const row of usable) byModel.set(row.model, [...(byModel.get(row.model) ?? []), row]);
  const models: ModelNudgeStats[] = [];
  for (const [model, rows] of byModel) {
    const modelCorrelation = correlation(rows.map((row) => row.adjustment), rows.map((row) => row.excess));
    const separateCases = independentCases(rows);
    models.push({
      model,
      cases: rows.length,
      separateCases,
      correlation: Math.round(modelCorrelation * 1000) / 1000,
      formulaHitRate: hitRate(rows, (row) => row.quant),
      finalHitRate: hitRate(rows, (row) => row.quant + row.adjustment),
      scale: separateCases >= MIN_SAMPLES ? nudgeScale(modelCorrelation, separateCases) : scale,
    });
  }
  const lift = (stats: ModelNudgeStats) => stats.finalHitRate - stats.formulaHitRate;
  const isRanked = (stats: ModelNudgeStats) => evidenceOf(stats) >= MIN_MODEL_CASES;
  const ranked = models.filter(isRanked).sort((a, b) => lift(b) - lift(a) || b.correlation - a.correlation);
  models.sort((a, b) => {
    const aRanked = isRanked(a) ? 0 : 1;
    const bRanked = isRanked(b) ? 0 : 1;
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
  return own && evidenceOf(own) >= MIN_SAMPLES ? own.scale : nudge.scale;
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

interface SideSample {
  score: number; // how far the score went this side (positive)
  right: boolean; // did the stock go this way vs the ASPI
  stockId?: number | null;
  date?: string | null;
}

function learnSide(scored: SideSample[]): SideResult {
  const evidence = independentCases(scored.filter(({ score }) => score >= THRESHOLD_CANDIDATES[0]));
  const at = (level: number) => {
    const rows = scored.filter(({ score }) => score >= level);
    return { cases: rows.length, hitRate: rows.length > 0 ? rows.filter(({ right }) => right).length / rows.length : null };
  };
  if (evidence < MIN_SIDE_CASES) return { level: NORMAL_THRESHOLD, ...at(NORMAL_THRESHOLD), evidence };
  // The signals just past a level (the next 10 points) must not lose to the market, or strong signals further up
  // would carry weak ones in the overall rate.
  const band = (level: number) => {
    const rows = scored.filter(({ score }) => score >= level && score < level + BAND_WIDTH);
    return { cases: independentCases(rows), hitRate: rows.length > 0 ? rows.filter(({ right }) => right).length / rows.length : null };
  };
  let chosen = MAX_THRESHOLD; // no level worked: ask for the strongest evidence
  for (const level of THRESHOLD_CANDIDATES) {
    const stats = at(level);
    const edge = band(level);
    const edgeOk = edge.cases < MIN_BAND_CASES || (edge.hitRate ?? 0) >= MIN_BAND_HIT_RATE;
    if (independentCases(scored.filter(({ score }) => score >= level)) >= MIN_SIDE_CASES && (stats.hitRate ?? 0) >= TARGET_HIT_RATE && edgeOk) {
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
  const buy = learnSide(scored.filter((sample) => sample.final > 0).map((sample) => ({ score: sample.final, right: sample.return5dPct > 0, stockId: sample.stockId, date: sample.date })));
  const sell = learnSide(scored.filter((sample) => sample.final < 0).map((sample) => ({ score: -sample.final, right: sample.return5dPct < 0, stockId: sample.stockId, date: sample.date })));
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
  const proof = proveWeights(samples);
  const weights = proof === 'passed' ? learnWeights(samples) : DEFAULT_WEIGHTS;
  const separateCases = independentCases(samples);
  const confidenceMap = confidenceBuckets(samples);
  const nudge = learnNudge(samples);
  const thresholds = learnThresholds(samples);
  const notes: string[] = [];
  if (proof === 'too_early') {
    notes.push(
      `${samples.length} scored signals so far, worth about ${separateCases} separate cases (results of daily signals on one stock overlap). The default weights are used until there are enough to learn from and to test the result on newer signals.`,
    );
  } else if (proof === 'failed') {
    notes.push('Learned weights did worse than the default weights on the newest signals, so the default weights stay in use. This is checked again after every close.');
  } else {
    notes.push(
      `Weights now: chart ${percent(weights.technical)}, news ${percent(weights.news)}, market mood ${percent(weights.market)}, company facts ${percent(weights.facts)} (defaults ${percent(DEFAULT_WEIGHTS.technical)} / ${percent(DEFAULT_WEIGHTS.news)} / ${percent(DEFAULT_WEIGHTS.market)} / ${percent(DEFAULT_WEIGHTS.facts)}).`,
    );
  }
  for (const bucket of confidenceMap) {
    if (evidenceOf(bucket) < MIN_BUCKET_CASES) continue;
    const gap = bucket.actual - bucket.predicted;
    if (Math.abs(gap) < 0.05) continue;
    const direction = gap < 0 ? 'too sure' : 'too modest';
    notes.push(`Signals shown at about ${percent(bucket.predicted)} sure were right ${percent(bucket.actual)} of the time (${bucket.cases} cases): they were ${direction}, so new ones are adjusted.`);
  }
  const nudgeEvidence = independentCases(nudgeSamples(samples));
  if (nudgeEvidence >= MIN_SAMPLES && nudge.formulaHitRate !== null && nudge.finalHitRate !== null) {
    const verdict = nudge.finalHitRate > nudge.formulaHitRate ? 'helped' : nudge.finalHitRate < nudge.formulaHitRate ? 'hurt' : 'made no difference';
    notes.push(
      `The AI nudge ${verdict}: the formula alone was right ${percent(nudge.formulaHitRate)} of the time, with the nudge ${percent(nudge.finalHitRate)} (${nudge.cases} cases). New nudges are scaled x${nudge.scale}.`,
    );
  } else if (nudge.cases > 0) {
    notes.push(`The AI nudge is measured from ${MIN_SAMPLES} separate AI cases (${nudgeEvidence} so far); until then it is used at full size.`);
  }
  if (thresholdsChanged(thresholds)) {
    notes.push(
      `Signal levels moved: BUY from +${thresholds.buy} (past BUYs there beat the ASPI ${thresholds.buyHitRate === null ? '-' : percent(thresholds.buyHitRate)} of the time, ${thresholds.buyCases} cases), SELL from -${thresholds.sell} (${thresholds.sellHitRate === null ? '-' : percent(thresholds.sellHitRate)}, ${thresholds.sellCases} cases). Defaults are +-${NORMAL_THRESHOLD}.`,
    );
  }
  return { weights, confidenceMap, nudge, thresholds, samples: samples.length, notes };
}
