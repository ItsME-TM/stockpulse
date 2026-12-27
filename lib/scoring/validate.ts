// "Do the new signal rules beat the old ones?" (pure). An honest out-of-sample check on our own scored signals:
// the rules are learned from the older 70% of signals only (minus the last few days, whose results overlap the test), then the old rules and the learned rules are both applied
// to the newest 30%, which the learning never saw, and graded the same way (against the ASPI, volatility HOLD band).
//
// Old rules: 45% chart / 35% news / 20% mood, no company facts, the AI nudge at full size, BUY / SELL at +-20.
// New rules: learned weights (incl. company facts), the AI nudge scaled per model, learned BUY / SELL levels.
import { buildCalibration, CalibrationSample, scaleForModel } from './calibration';
import { splitByDate } from './evidence';
import { DEFAULT_THRESHOLDS, finalScore, HOLD_BAND_PCT, isHit, MAX_SCALED_ADJUSTMENT, quantScore, ScoreWeights, Signal, signalFromScore } from './scores';

export const OLD_WEIGHTS: ScoreWeights = { technical: 0.45, news: 0.35, market: 0.2, facts: 0 };
export const TRAIN_SHARE = 0.7;
export const MIN_TEST_SIGNALS = 30;

export interface RuleStats {
  label: string;
  cases: number;
  hitRate: number | null; // share graded right
  buys: number;
  sells: number;
  buyExcess: number | null; // average 5-day return beyond the ASPI of BUY / STRONG_BUY signals
  sellExcess: number | null; // same for SELL / STRONG_SELL (negative is good)
  spread: number | null; // buyExcess - sellExcess: how much better the BUYs did than the SELLs
}

export interface RuleComparison {
  trainCases: number;
  testCases: number;
  testFrom: string | null;
  testTo: string | null;
  rules: RuleStats[]; // old rules, new rules, always HOLD
  verdict: string;
}

type Usable = CalibrationSample & { return5dPct: number; technical: number; news: number; mood: number; date: string };

function usable(samples: CalibrationSample[]): Usable[] {
  return samples
    .filter((sample): sample is Usable => sample.return5dPct !== null && sample.technical !== null && sample.news !== null && sample.mood !== null && Boolean(sample.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function average(values: number[]): number | null {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function round(value: number | null, digits = 2): number | null {
  if (value === null) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function ruleStats(label: string, rows: { signal: Signal | string; excess: number; holdBand: number }[]): RuleStats {
  const graded = rows.map((row) => isHit(row.signal, row.excess, row.holdBand));
  const buyRows = rows.filter((row) => row.signal === 'BUY' || row.signal === 'STRONG_BUY');
  const sellRows = rows.filter((row) => row.signal === 'SELL' || row.signal === 'STRONG_SELL');
  const buyExcess = average(buyRows.map((row) => row.excess));
  const sellExcess = average(sellRows.map((row) => row.excess));
  return {
    label,
    cases: rows.length,
    hitRate: rows.length > 0 ? round(graded.filter(Boolean).length / rows.length, 3) : null,
    buys: buyRows.length,
    sells: sellRows.length,
    buyExcess: round(buyExcess),
    sellExcess: round(sellExcess),
    spread: buyExcess !== null && sellExcess !== null ? round(buyExcess - sellExcess) : null,
  };
}

function verdictFor(oldRules: RuleStats, newRules: RuleStats): string {
  if (oldRules.hitRate === null || newRules.hitRate === null) return 'Not enough scored signals to compare yet.';
  const points = Math.round((newRules.hitRate - oldRules.hitRate) * 1000) / 10;
  const spreadNote =
    oldRules.spread !== null && newRules.spread !== null
      ? ` BUYs beat SELLs by ${newRules.spread.toFixed(2)} points (old rules: ${oldRules.spread.toFixed(2)}).`
      : '';
  if (Math.abs(points) < 1) return `About the same: ${Math.round(newRules.hitRate * 100)}% right vs ${Math.round(oldRules.hitRate * 100)}% with the old rules.${spreadNote}`;
  if (points > 0) return `The new rules did better: right ${Math.round(newRules.hitRate * 100)}% of the time vs ${Math.round(oldRules.hitRate * 100)}% (+${points} points).${spreadNote}`;
  return `The new rules did worse: right ${Math.round(newRules.hitRate * 100)}% of the time vs ${Math.round(oldRules.hitRate * 100)}% (${points} points).${spreadNote}`;
}

export function compareRules(samples: CalibrationSample[]): RuleComparison | null {
  const { train, test } = splitByDate(usable(samples), TRAIN_SHARE);
  if (test.length < MIN_TEST_SIGNALS) return null;

  const learned = buildCalibration(train);
  const graded = (signal: Signal, row: Usable) => ({ signal, excess: row.return5dPct, holdBand: row.holdBand ?? HOLD_BAND_PCT });
  const hasNudge = (row: Usable) => row.llmAdjustment != null && Boolean(row.model) && row.model !== 'quant-only';

  const oldRows = test.map((row) => {
    const quant = quantScore(row.technical, row.news, row.mood, OLD_WEIGHTS);
    return graded(signalFromScore(finalScore(quant, hasNudge(row) ? (row.llmAdjustment as number) : 0), DEFAULT_THRESHOLDS), row);
  });
  const newRows = test.map((row) => {
    const quant = quantScore(row.technical, row.news, row.mood, learned.weights, row.facts ?? 0);
    const nudge = hasNudge(row) ? (row.llmAdjustment as number) * scaleForModel(learned.nudge, row.model as string) : 0;
    return graded(signalFromScore(finalScore(quant, nudge, MAX_SCALED_ADJUSTMENT), learned.thresholds), row);
  });
  const holdRows = test.map((row) => graded('HOLD', row));

  const oldStats = ruleStats('Old rules', oldRows);
  const newStats = ruleStats('New rules', newRows);
  return {
    trainCases: train.length,
    testCases: test.length,
    testFrom: test[0]?.date ?? null,
    testTo: test[test.length - 1]?.date ?? null,
    rules: [oldStats, newStats, ruleStats('Always HOLD (baseline)', holdRows)],
    verdict: verdictFor(oldStats, newStats),
  };
}
