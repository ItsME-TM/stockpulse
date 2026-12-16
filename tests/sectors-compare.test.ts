// Tests: the sector heatmap and comparing two stocks.
import { describe, expect, it } from 'vitest';
import { heatStep, periodDates, sectorMoves } from '@/lib/market/sectors';
import { compareLines, indexedSeries, returnOver } from '@/lib/fundamentals/compare';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { formatSectors } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';
import { toPlainText } from '@/lib/telegram/layout';

function tradingDates(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `2026-${String(Math.floor(index / 28) + 1).padStart(2, '0')}-${String((index % 28) + 1).padStart(2, '0')}`);
}

describe('sector heatmap', () => {
  it('picks the dates 5, 21 and 63 trading days back', () => {
    const dates = tradingDates(70);
    const picked = periodDates(dates)!;
    expect(picked.now).toBe(dates[69]);
    expect(picked.past.week).toBe(dates[64]);
    expect(picked.past.month).toBe(dates[48]);
    expect(picked.past.quarter).toBe(dates[6]);
    expect(periodDates(dates.slice(0, 10))!.past.quarter).toBeNull();
  });

  it('uses the median stock and skips one-stock sectors', () => {
    const stocks = [
      { id: 1, sector: 'Banks' },
      { id: 2, sector: 'Banks' },
      { id: 3, sector: 'Banks' },
      { id: 4, sector: 'Capital Goods' },
      { id: 5, sector: 'Capital Goods' },
      { id: 6, sector: 'Utilities' }, // alone: no median
    ];
    const closes = new Map<string, Map<number, number>>([
      ['now', new Map([[1, 110], [2, 102], [3, 200], [4, 90], [5, 94], [6, 50]])],
      ['month', new Map([[1, 100], [2, 100], [3, 100], [4, 100], [5, 100], [6, 100]])],
    ]);
    const moves = sectorMoves(stocks, closes, { now: 'now', past: { week: null, month: 'month', quarter: null } }, new Set(['Banks']));
    expect(moves.map((move) => move.sector)).toEqual(['Banks', 'Capital Goods']);
    expect(moves[0].changes.month).toBeCloseTo(10, 6); // median of +10, +2, +100: one jump does not distort it
    expect(moves[0].risingShare).toBe(100);
    expect(moves[0].isYours).toBe(true);
    expect(moves[1].changes.month).toBeCloseTo(-8, 6);
    expect(moves[1].changes.week).toBeNull();
  });

  it('colours with a neutral middle', () => {
    expect(heatStep(0.4)).toBe(0);
    expect(heatStep(2)).toBe(1);
    expect(heatStep(-5)).toBe(-2);
    expect(heatStep(12)).toBe(3);
    expect(heatStep(null)).toBe(0);
  });

  it('answers /sectors', () => {
    expect(COMMANDS.some((command) => command.name === 'sectors')).toBe(true);
    const text = toPlainText(formatSectors([{ sector: 'Banks', stocks: 12, changes: { week: 1, month: 4, quarter: 9 }, risingShare: 70, isYours: true }], '2026-11-25'));
    expect(text).toContain('⭐ Banks\n   1W ▲ +1.00%   1M ▲ +4.00%   3M ▲ +9.00%');
    expect(text).toContain('⭐ = you hold shares in it');
    expect(text).not.toContain('not enough');
  });
});

describe('compare two stocks', () => {
  const base = { id: 1, symbol: 'JKH.N0000', name: 'JKH', sector: 'Capital Goods', board: null, price: 20, changePct: null, marketCap: 3.5e11, pe: 12.34, pbv: 1.1, epsTtm: null, epsBasis: null, navPerShare: null, roePct: 9.5, profitGrowthPct: null, revenueGrowthPct: null, dividendYieldPct: 2, debtToEquity: null, betaAspi: 1.05, fromHighPct: -8, turnoverYtd: null, periodEnd: null, stale: false, sourceUrl: null, figuresSource: null, figuresUpdated: null, onTradingView: true } as ScreenerRow;

  it('lines up the key numbers', () => {
    const lines = compareLines(base, { ...base, symbol: 'HAYL.N0000', pe: null, marketCap: 5e10 });
    const pe = lines.find((line) => line.label === 'P/E')!;
    expect(pe).toMatchObject({ a: '12.3x', b: '-' });
    expect(lines.find((line) => line.label === 'Market cap')).toMatchObject({ a: 'Rs 350.0 bn', b: 'Rs 50.0 bn' });
  });

  it('measures returns and indexes both prices from the first shared day', () => {
    const seriesA: [string, number][] = [['d1', 10], ['d2', 11], ['d3', 12]];
    const seriesB: [string, number][] = [['d2', 50], ['d3', 45]];
    expect(returnOver(seriesA, 2)).toBeCloseTo(20, 6);
    expect(returnOver(seriesA, 5)).toBeNull();
    const points = indexedSeries(seriesA, seriesB, [['d2', 1000], ['d3', 1010]]);
    expect(points.map((point) => point.date)).toEqual(['d2', 'd3']);
    expect(points[1].aPct).toBeCloseTo((12 / 11 - 1) * 100, 6);
    expect(points[1].bPct).toBeCloseTo(-10, 6);
    expect(points[1].aspiPct).toBeCloseTo(1, 6);
    expect(indexedSeries(seriesA, [], [])).toEqual([]);
  });
});
