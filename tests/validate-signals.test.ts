// Tests: old-vs-new rules out-of-sample check, and the "app's signals" backtest rule.
import { describe, expect, it } from 'vitest';
import { CalibrationSample } from '@/lib/scoring/calibration';
import { compareRules, ruleStats } from '@/lib/scoring/validate';
import { runBacktest, signalScore, StockSeries } from '@/lib/backtest/engine';

function day(index: number): string {
  return new Date(Date.UTC(2026, 0, 1) + index * 86_400_000).toISOString().slice(0, 10);
}

describe('rule stats', () => {
  it('measures hit rate and how BUYs did vs SELLs', () => {
    const stats = ruleStats('x', [
      { signal: 'BUY', excess: 2, holdBand: 3 },
      { signal: 'BUY', excess: -1, holdBand: 3 },
      { signal: 'SELL', excess: -3, holdBand: 3 },
      { signal: 'HOLD', excess: 1, holdBand: 3 },
    ]);
    expect(stats).toMatchObject({ cases: 4, hitRate: 0.75, buys: 2, sells: 1, buyExcess: 0.5, sellExcess: -3, spread: 3.5 });
  });
});

describe('old vs new rules', () => {
  it('needs enough signals in the test part', () => {
    expect(compareRules([])).toBeNull();
  });

  // News predicts the excess return, the chart does not, and the AI nudge points the wrong way.
  function samples(count: number): CalibrationSample[] {
    return Array.from({ length: count }, (_, index) => {
      const news = Math.sin(index * 12.9898) * 0.9;
      const technical = Math.sin(index * 78.233) * 60;
      const excess = news * 8;
      return {
        confidence: 0.5, hit5d: null, return5dPct: excess, technical, news, mood: 0, facts: null,
        quant: null, llmAdjustment: -Math.sign(excess) * 15, model: 'bad/model', holdBand: 3, final: null, date: day(index),
      };
    });
  }

  it('learns from older signals only and tests on the newest ones', () => {
    const result = compareRules(samples(600));
    expect(result).not.toBeNull();
    expect(result!.trainCases).toBe(416); // days 416-419 are left out: their 5-day results reach into the test
    expect(result!.testCases).toBe(180);
    expect(result!.testFrom).toBe(day(420));
    const [oldRules, newRules, hold] = result!.rules;
    expect(hold.label).toMatch(/HOLD/);
    expect(newRules.hitRate!).toBeGreaterThan(oldRules.hitRate!); // more news weight, smaller harmful nudge
    expect(result!.verdict).toMatch(/new rules did better/);
  });
});

describe("the app's signals rule", () => {
  it('uses only fresh BUY signals on or before the day', () => {
    const signals: [string, number, boolean][] = [
      [day(0), 30, true],
      [day(5), 10, false],
      [day(20), 40, true],
    ];
    expect(signalScore(signals, day(2))).toBe(30);
    expect(signalScore(signals, day(6))).toBeNull(); // latest says HOLD
    expect(signalScore(signals, day(21))).toBe(40);
    expect(signalScore(signals, day(40))).toBeNull(); // stale
    expect(signalScore([], day(1))).toBeNull();
  });

  it('starts at the first signal and buys the BUY-rated stock', () => {
    const series = (stockId: number, symbol: string, growth: number): StockSeries => ({
      stockId,
      symbol,
      points: Array.from({ length: 90 }, (_, index) => [day(index), 100 * (1 + growth) ** index, 1_000_000] as [string, number, number]),
    });
    const aspi: [string, number][] = Array.from({ length: 90 }, (_, index) => [day(index), 1000]);
    const result = runBacktest({
      stocks: [series(1, 'UP.N0000', 0.002), series(2, 'FLAT.N0000', 0)],
      aspi,
      dividends: new Map(),
      signals: new Map([[1, [[day(30), 35, true] as [string, number, boolean]]]]),
      strategy: 'ai_signals',
      topN: 1,
      rebalance: 'monthly',
      capitalRs: 1_000_000,
    });
    expect(result).not.toBeNull();
    expect(result!.startDate >= day(30)).toBe(true);
    expect(result!.rebalances[0].picks).toEqual(['UP.N0000']);
  });
});
