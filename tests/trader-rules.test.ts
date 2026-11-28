// Tests: trader rules (trailing stop, RSI, moving-average crosses), their maths, and the intraday trailing stop.
import { describe, expect, it } from 'vitest';
import { checkRules, describeRule, getRuleDefinition, RuleRow } from '@/lib/rules/rules';
import { crossedAverage, currentRunStart, dropFromPeakPct, HoldingPeak, technicalSnapshot } from '@/lib/rules/technical';
import { findIntradayAlerts } from '@/lib/alerts/intraday';
import { addDays } from '@/lib/dates';

const JKH = 1;
const START = '2026-01-01';

function series(closes: number[]): [string, number][] {
  return closes.map((close, index) => [addDays(START, index), close]);
}

function rule(kind: RuleRow['kind'], threshold: number, stockId: number | null = JKH): RuleRow {
  return { id: 5, kind, threshold, stockId, symbol: stockId === null ? null : 'JKH.N0000', note: null };
}

const peak: HoldingPeak = { highestClose: 200, highestOn: '2026-09-12', since: '2026-03-01' };

function riskWith(price: number | null) {
  return { positions: [{ stockId: JKH, symbol: 'JKH.N0000', price, avgCost: 150, weightPct: 100, value: 1000, daysToSell: 1 }], sectors: [], beta: null } as any;
}

describe('technical snapshot', () => {
  it('works out today and yesterday for each moving average', () => {
    const closes = Array.from({ length: 25 }, (_, index) => 100 + index);
    const snapshot = technicalSnapshot(series(closes));
    expect(snapshot?.close).toBe(124);
    expect(snapshot?.previousClose).toBe(123);
    expect(snapshot?.averages[20].now).toBeCloseTo(114.5);
    expect(snapshot?.averages[20].before).toBeCloseTo(113.5);
    expect(snapshot?.averages[200].now).toBeNull();
  });

  it('detects a close crossing below and above the average on the newest day', () => {
    const flat = Array.from({ length: 20 }, () => 100);
    const below = technicalSnapshot(series([...flat, 90]));
    const above = technicalSnapshot(series([...flat, 110]));
    expect(below && crossedAverage(below, 20, 'below')).toBe(true);
    expect(below && crossedAverage(below, 20, 'above')).toBe(false);
    expect(above && crossedAverage(above, 20, 'above')).toBe(true);
    // Already below yesterday too: no new cross today.
    const stillBelow = technicalSnapshot(series([...flat, 90, 89]));
    expect(stillBelow && crossedAverage(stillBelow, 20, 'below')).toBe(false);
  });

  it('gives an RSI near 100 after only rises', () => {
    const rising = technicalSnapshot(series(Array.from({ length: 30 }, (_, index) => 100 + index)));
    expect(rising?.rsi14).toBeGreaterThan(95);
  });
});

describe('trailing stop maths', () => {
  it('measures the fall from the highest close since you bought', () => {
    expect(dropFromPeakPct(170, peak)).toBeCloseTo(15);
    expect(dropFromPeakPct(210, peak)).toBe(0);
  });

  it('finds the start of the current holding, not an earlier one you sold', () => {
    const trades = [
      { tradeDate: '2025-01-10', kind: 'buy', quantity: 100 },
      { tradeDate: '2025-06-01', kind: 'sell', quantity: 100 },
      { tradeDate: '2026-02-03', kind: 'buy', quantity: 50 },
      { tradeDate: '2026-03-03', kind: 'buy', quantity: 50 },
      { tradeDate: '2026-04-03', kind: 'sell', quantity: 30 },
    ];
    expect(currentRunStart(trades)).toBe('2026-02-03');
    expect(currentRunStart([...trades, { tradeDate: '2026-05-01', kind: 'sell', quantity: 70 }])).toBeNull();
    expect(currentRunStart([{ tradeDate: '2026-01-05', kind: 'opening', quantity: 10 }])).toBe('2026-01-05');
  });
});

describe('trader rules in the daily check', () => {
  it('fires the trailing stop only past the limit', () => {
    const peaks = new Map([[JKH, peak]]);
    const broken = checkRules([rule('trailing_stop_pct', 15, null)], riskWith(168), new Map(), new Map(), { peaks });
    expect(broken[0].breaches[0].message).toBe(
      'JKH is at Rs 168.00, 16% below its highest close since you bought (Rs 200.00 on 2026-09-12). Your trailing stop is 15%.',
    );
    expect(checkRules([rule('trailing_stop_pct', 15, null)], riskWith(180), new Map(), new Map(), { peaks })[0].breaches).toEqual([]);
    // No peaks loaded: quiet.
    expect(checkRules([rule('trailing_stop_pct', 15, null)], riskWith(100), new Map())[0].breaches).toEqual([]);
  });

  it('fires RSI and average-cross rules from the snapshot', () => {
    const flat = Array.from({ length: 30 }, () => 100);
    const falling = technicalSnapshot(series([...flat, 99, 97, 94, 90, 85, 80, 76, 72, 70, 68, 66, 64, 62, 60, 58]));
    const technicals = new Map([[JKH, falling!]]);
    const checks = checkRules([rule('rsi_below', 30), rule('rsi_above', 70)], riskWith(58), new Map(), new Map(), { technicals });
    expect(checks[0].breaches).toHaveLength(1);
    expect(checks[0].breaches[0].message).toContain("JKH's RSI(14) is");
    expect(checks[1].breaches).toEqual([]);

    const crossed = technicalSnapshot(series([...Array.from({ length: 50 }, () => 100), 95]));
    const crossChecks = checkRules([rule('cross_below_average', 50)], riskWith(95), new Map(), new Map(), { technicals: new Map([[JKH, crossed!]]) });
    expect(crossChecks[0].breaches[0].message).toBe(`JKH closed at Rs 95.00 on ${addDays(START, 50)}, below its 50-day average (Rs 99.90).`);
  });

  it('describes the new rules and limits the average lengths', () => {
    expect(describeRule(rule('cross_below_average', 200))).toBe('Alert me when a stock closes below its 200-day average (20, 50 or 200) (JKH.N0000)');
    expect(getRuleDefinition('cross_above_average')?.allowedValues).toEqual([20, 50, 200]);
    expect(getRuleDefinition('trailing_stop_pct')?.needsStock).toBe(false);
  });
});

describe('intraday trailing stop', () => {
  it('alerts on the live price once per rule and stock', () => {
    const held = [{ stockId: JKH, symbol: 'JKH.N0000', avgCost: 150 }];
    const live = new Map([[JKH, { price: 165, changePct: -2 }]]);
    const alerts = findIntradayAlerts({ rules: [rule('trailing_stop_pct', 15, null)], planned: [], held, live, peaks: new Map([[JKH, peak]]) });
    expect(alerts.map((alert) => alert.key)).toEqual(['trail:5:1']);
    const noPeaks = findIntradayAlerts({ rules: [rule('trailing_stop_pct', 15, null)], planned: [], held, live });
    expect(noPeaks).toEqual([]);
  });
});
