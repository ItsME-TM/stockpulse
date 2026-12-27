// Tests: overlapping results count once, tests never peek at the answers, and learned weights must earn their place.
import { describe, expect, it } from 'vitest';
import { buildCalibration, CalibrationSample, DEFAULT_WEIGHTS, learnThresholds, learnWeights, proveWeights } from '@/lib/scoring/calibration';
import { independentCases, splitByDate } from '@/lib/scoring/evidence';

function day(index: number): string {
  return new Date(Date.UTC(2026, 0, 1) + index * 86_400_000).toISOString().slice(0, 10);
}
const wave = (seed: number) => Math.sin(seed * 12.9898 + 4.1) * Math.cos(seed * 78.233);

// 22 stocks a day. newsEffect(day): how news moved the next 5 days.
function history(days: number, newsEffect: (day: number) => number): CalibrationSample[] {
  return Array.from({ length: days * 22 }, (_, index) => {
    const date = Math.floor(index / 22);
    const news = wave(index);
    return {
      confidence: 0.5, hit5d: null, technical: wave(index + 5000) * 100, news, mood: wave(date + 9000), facts: null,
      return5dPct: news * newsEffect(date) + wave(index + 20000) * 2, stockId: index % 22, date: day(date),
    };
  });
}

describe('separate cases', () => {
  it('counts daily signals on one stock once per 5 days', () => {
    const daily = Array.from({ length: 20 }, (_, index) => ({ stockId: 1, date: day(index) }));
    expect(independentCases(daily)).toBe(4);
    expect(independentCases([...daily, ...daily.map((row) => ({ ...row, stockId: 2 }))])).toBe(8);
    expect(independentCases([{}, {}, {}])).toBe(3); // nothing to go on: as before
  });

  it('three days of signals are not enough to learn from', () => {
    expect(learnWeights(history(3, () => 6))).toEqual(DEFAULT_WEIGHTS); // 66 rows, 22 cases
    const rows = Array.from({ length: 40 }, (_, index) => ({ confidence: 0.5, hit5d: null, return5dPct: 1, technical: 0, news: 0, mood: 0, final: 30, stockId: index % 10, date: day(Math.floor(index / 10)) }));
    expect(learnThresholds(rows).buy).toBe(20);
  });
});

describe('fair test split', () => {
  it('splits between days and leaves out results that reach into the test', () => {
    const { train, test } = splitByDate(history(40, () => 0), 0.7);
    expect(test[0].date).toBe(day(28));
    expect(train[train.length - 1].date).toBe(day(23)); // 23 + 5 = 28: its result is known when the test starts
    expect(test.length).toBe(12 * 22);
    expect(splitByDate([], 0.7)).toEqual({ train: [], test: [] });
  });
});

describe('learned weights must prove themselves', () => {
  it('uses them when they also worked on newer signals', () => {
    const rows = history(120, () => 6);
    expect(proveWeights(rows)).toBe('passed');
    expect(buildCalibration(rows).weights.news).toBeGreaterThan(DEFAULT_WEIGHTS.news);
  });

  it('keeps the defaults when what worked before stopped working', () => {
    const rows = history(120, (date) => (date < 84 ? 6 : -6));
    expect(proveWeights(rows)).toBe('failed');
    const calibration = buildCalibration(rows);
    expect(calibration.weights).toEqual(DEFAULT_WEIGHTS);
    expect(calibration.notes[0]).toContain('did worse');
  });

  it('waits when there is too little to test on', () => {
    expect(proveWeights(history(12, () => 6))).toBe('too_early');
    expect(proveWeights([])).toBe('too_early');
  });
});

describe('what each part adds', () => {
  it('leaves the weights nearly alone when nothing predicts anything', () => {
    const weights = learnWeights(history(120, () => 0));
    for (const part of ['technical', 'news', 'market', 'facts'] as const) expect(Math.abs(weights[part] - DEFAULT_WEIGHTS[part])).toBeLessThan(0.1);
  });

  it('does not credit the chart for a move the news explains', () => {
    const rows = history(120, () => 6).map((row, index) => ({ ...row, technical: (row.news as number) * 70 + wave(index + 5000) * 40 }));
    expect(learnWeights(rows).technical).toBeLessThan(DEFAULT_WEIGHTS.technical);
  });

  it('one huge jump does not set the weights', () => {
    const rows = history(60, () => 0);
    const jump = rows.map((row, index) => (index === 700 ? { ...row, technical: 100, return5dPct: 400 } : row));
    expect(Math.abs(learnWeights(jump).technical - learnWeights(rows).technical)).toBeLessThan(0.05);
  });

  it('never gives weight for pointing the wrong way, and copes with constant parts', () => {
    // The chart works, news points the wrong way, the market mood never changes.
    const rows = history(120, () => -6).map((row) => ({ ...row, mood: 0, return5dPct: (row.return5dPct as number) + (row.technical as number) / 20 }));
    const weights = learnWeights(rows);
    expect(weights.technical).toBeGreaterThan(DEFAULT_WEIGHTS.technical);
    expect(weights.news).toBeLessThan(DEFAULT_WEIGHTS.news);
    expect(Object.values(weights).every(Number.isFinite)).toBe(true);
  });
});
