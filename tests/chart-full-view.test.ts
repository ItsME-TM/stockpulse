import { describe, expect, it } from 'vitest';
import { filterByRange, indexAtShare, pointerShare, rangeOptions, rebaseReturns, runningTotal, scaleHeights } from '@/lib/ui/chart-range';
import { arrangeSectors, type SectorMove } from '@/lib/market/sectors';

function days(start: string, count: number, step = 1): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(first + i * step * 86_400_000).toISOString().slice(0, 10));
}

describe('rangeOptions', () => {
  it('offers only ranges shorter than the history, then All', () => {
    expect(rangeOptions(days('2026-01-01', 100))).toEqual(['1M', '3M', 'All']);
    expect(rangeOptions(days('2022-01-01', 1500))).toEqual(['1M', '3M', '6M', '1Y', '3Y', 'All']);
  });
  it('offers only All for a short or empty history', () => {
    expect(rangeOptions(days('2026-01-01', 20))).toEqual(['All']);
    expect(rangeOptions([])).toEqual(['All']);
    expect(rangeOptions(['2026-01-01'])).toEqual(['All']);
  });
});

describe('filterByRange', () => {
  const items = days('2026-01-01', 120).map((date, i) => ({ date, value: i }));
  it('keeps the last month counted back from the newest date', () => {
    const kept = filterByRange(items, (item) => item.date, '1M');
    expect(kept[0].date).toBe('2026-03-31');
    expect(kept[kept.length - 1].date).toBe('2026-04-30');
    expect(kept).toHaveLength(31);
  });
  it('keeps everything for All', () => {
    expect(filterByRange(items, (item) => item.date, 'All')).toBe(items);
  });
  it('always keeps at least two points', () => {
    const sparse = [{ date: '2025-01-01' }, { date: '2025-06-01' }, { date: '2026-06-01' }];
    expect(filterByRange(sparse, (item) => item.date, '1M')).toEqual(sparse.slice(-2));
  });
});

describe('rebaseReturns', () => {
  it('restarts the line at 0% from the first value shown', () => {
    const rebased = rebaseReturns([null, 10, 21]);
    expect(rebased[0]).toBeNull();
    expect(rebased[1]).toBeCloseTo(0);
    expect(rebased[2]).toBeCloseTo(10); // 1.21 / 1.10 - 1
  });
  it('leaves an all-gap line alone', () => {
    expect(rebaseReturns([null, null])).toEqual([null, null]);
  });
});

describe('runningTotal', () => {
  it('adds up from the first value shown and keeps gaps', () => {
    expect(runningTotal([5, -2, null, 4])).toEqual([5, 3, null, 7]);
  });
});

describe('pointerShare and indexAtShare', () => {
  const box = { left: 100, top: 50, width: 200, height: 400 };
  it('reads across the width when upright', () => {
    expect(pointerShare(150, 999, box, false)).toBeCloseTo(0.25);
  });
  it('reads down the height when the view is turned sideways', () => {
    expect(pointerShare(999, 350, box, true)).toBeCloseTo(0.75);
  });
  it('stays between the two ends', () => {
    expect(pointerShare(0, 0, box, false)).toBe(0);
    expect(pointerShare(1000, 0, box, false)).toBe(1);
  });
  it('picks the nearest point', () => {
    expect(indexAtShare(0, 10)).toBe(0);
    expect(indexAtShare(1, 10)).toBe(9);
    expect(indexAtShare(0.5, 11)).toBe(5);
  });
});

describe('scaleHeights', () => {
  it('splits the height in proportion, with a floor', () => {
    expect(scaleHeights([200, 100], 600)).toEqual([400, 200]);
    expect(scaleHeights([200, 10], 210, 40)).toEqual([200, 40]);
  });
});

describe('arrangeSectors', () => {
  const move = (sector: string, week: number | null, month: number | null, rising: number | null, isYours = false): SectorMove => ({
    sector,
    stocks: 3,
    changes: { week, month, quarter: null },
    risingShare: rising,
    isYours,
  });
  const moves = [move('Banks', 1, -2, 40, true), move('Hotels', -3, 5, 70), move('Plantations', 2, null, null, true)];

  it('sorts by the chosen period, biggest first, gaps last', () => {
    expect(arrangeSectors(moves, 'month', 'all', false).map((m) => m.sector)).toEqual(['Hotels', 'Banks', 'Plantations']);
    expect(arrangeSectors(moves, 'week', 'all', false).map((m) => m.sector)).toEqual(['Plantations', 'Banks', 'Hotels']);
    expect(arrangeSectors(moves, 'name', 'all', false).map((m) => m.sector)).toEqual(['Banks', 'Hotels', 'Plantations']);
  });
  it('keeps only rising or falling sectors over the sorted period', () => {
    expect(arrangeSectors(moves, 'week', 'down', false).map((m) => m.sector)).toEqual(['Hotels']);
    expect(arrangeSectors(moves, 'rising', 'up', false).map((m) => m.sector)).toEqual(['Hotels']); // one month when sorting by rising share
  });
  it('keeps only your sectors', () => {
    expect(arrangeSectors(moves, 'month', 'all', true).map((m) => m.sector)).toEqual(['Banks', 'Plantations']);
  });
});
