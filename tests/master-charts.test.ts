// Tests: the dashboard master charts' data (lining series up, % change, ASPI in dollars, correlation, drivers).
import { describe, expect, it } from 'vitest';
import { alignAsOf, alignExact, correlation, correlationWords, dailyReturns, driverFor, heatmap, MasterData, ratio, rebase, sliceWindow } from '@/lib/market/master-charts';

describe('alignAsOf / alignExact', () => {
  const dates = ['2026-01-02', '2026-01-03', '2026-01-06'];
  it('carries the last world price forward onto CSE days', () => {
    expect(alignAsOf(dates, [['2026-01-01', 10], ['2026-01-05', 12]])).toEqual([10, 10, 12]);
    expect(alignAsOf(dates, [['2026-01-03', 5]])).toEqual([null, 5, 5]);
  });
  it('keeps daily flows only on their own day', () => {
    expect(alignExact(dates, [['2026-01-03', 7]])).toEqual([null, 7, null]);
  });
});

describe('rebase / ratio / dailyReturns', () => {
  it('turns values into % change from the first one', () => {
    expect(rebase([null, 100, 110, 90])).toEqual([null, 0, 10, -10]);
  });
  it('divides day by day, e.g. the ASPI in dollars', () => {
    expect(ratio([300, 330, null], [300, 300, 300])).toEqual([1, 1.1, null]);
  });
  it('gives day-on-day returns with gaps as null', () => {
    const returns = dailyReturns([100, 110, null, 50]);
    expect(returns[0]).toBeNull();
    expect(returns[1]).toBeCloseTo(10);
    expect(returns[2]).toBeNull();
    expect(returns[3]).toBeNull();
  });
});

describe('correlation', () => {
  const up = Array.from({ length: 12 }, (_, index) => index + Math.sin(index));
  it('is +1 for the same moves and -1 for opposite moves', () => {
    expect(correlation(up, up.map((value) => value * 2 + 1)).value).toBe(1);
    expect(correlation(up, up.map((value) => -value)).value).toBe(-1);
  });
  it('needs at least 10 shared days', () => {
    expect(correlation(up.slice(0, 5), up.slice(0, 5))).toEqual({ value: null, days: 5 });
  });
  it('describes the number in words', () => {
    expect(correlationWords(0.7)).toBe('strongly moved together');
    expect(correlationWords(-0.4)).toBe('somewhat moved in opposite directions');
    expect(correlationWords(0.05)).toBe('no clear link');
    expect(correlationWords(null)).toBe('not enough data');
  });
});

describe('driverFor', () => {
  it('uses the company override first', () => {
    expect(driverFor('LIOC.N0000', 'Energy').code).toBe('brent');
  });
  it('falls back to the US dollar when nothing is known', () => {
    expect(driverFor('XYZ.N0000', null)).toEqual({ code: 'usd_lkr', why: null });
  });
});

describe('sliceWindow and heatmap', () => {
  const n = 30;
  const wave = Array.from({ length: n }, (_, index) => 100 + index + 5 * Math.sin(index));
  const data: MasterData = {
    dates: Array.from({ length: n }, (_, index) => `d${String(index).padStart(2, '0')}`),
    aspi: wave,
    sl20: wave.map((value) => value * 2),
    foreignNet: wave.map(() => null),
    world: { brent: wave.map((value) => 200 - value), gold: wave, usd_lkr: wave.map(() => 300), wheat: wave, coal: wave },
    stocks: [{ stockId: 1, symbol: 'ABC.N0000', sector: null, driver: 'usd_lkr', driverWhy: null, closes: wave }],
  };
  it('keeps only the last days of every series', () => {
    const windowed = sliceWindow(data, 20);
    expect(windowed.dates).toHaveLength(20);
    expect(windowed.stocks[0].closes).toHaveLength(20);
    expect(windowed.world.brent[0]).toBe(data.world.brent[10]);
  });
  it('fills one row per index and stock', () => {
    const rows = heatmap(data);
    expect(rows.map((row) => row.label)).toEqual(['ASPI', 'S&P SL20', 'ABC']);
    expect(rows[0].cells[1].value).toBeCloseTo(1); // gold moves exactly with it
    expect(rows[0].cells[0].value as number).toBeLessThan(0); // oil is its mirror image
    expect(rows[0].cells[2].value).toBeNull(); // a flat rupee has no movement
    expect(rows[0].cells[3].value).toBeNull(); // no foreign flow data
  });
});
