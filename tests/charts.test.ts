// Tests: the stock page indicator lines and the portfolio allocation split.
import { describe, expect, it } from 'vitest';
import { technicalSeries } from '@/lib/indicators/series';
import { buildAllocation, MAX_SECTORS, OTHER_SECTOR } from '@/lib/portfolio/allocation';

function days(count: number, closeOf: (index: number) => number) {
  return Array.from({ length: count }, (_, index) => ({
    date: `2026-01-${String(index + 1).padStart(3, '0')}`,
    close: closeOf(index),
    volume: 1000 + index,
  }));
}

describe('technicalSeries', () => {
  it('lines the indicators up with the dates and leaves them empty until there is enough history', () => {
    const points = technicalSeries(days(60, (index) => 100 + index));
    expect(points).toHaveLength(60);
    expect(points[18].sma20).toBeNull();
    expect(points[19].sma20).toBeCloseTo(109.5); // average of 100..119
    expect(points[48].sma50).toBeNull();
    expect(points[49].sma50).toBeCloseTo(124.5);
    expect(points[13].rsi14).toBeNull();
    expect(points[59].rsi14).toBe(100); // only rises
    expect(points[59].bbUpper as number).toBeGreaterThan(points[59].sma20 as number);
    expect(points[59].bbLower as number).toBeLessThan(points[59].sma20 as number);
  });

  it('keeps only the last days after warming up', () => {
    const points = technicalSeries(days(80, () => 50), 30);
    expect(points).toHaveLength(30);
    expect(points[0].date).toBe('2026-01-051');
    expect(points[0].sma50).toBe(50); // already filled at the left edge
    expect(points[0].volume).toBe(1050);
  });
});

describe('buildAllocation', () => {
  it('splits value by sector and adds up the targets', () => {
    const result = buildAllocation([
      { symbol: 'COMB', sector: 'Banks', value: 600, targetPct: 30 },
      { symbol: 'HNB', sector: 'Banks', value: 200, targetPct: null },
      { symbol: 'JKH', sector: 'Capital Goods', value: 200, targetPct: 20 },
      { symbol: 'XYZ', sector: null, value: 0, targetPct: 10 }, // no price: left out
    ]);
    expect(result.total).toBe(1000);
    expect(result.sectors.map((slice) => [slice.sector, slice.pct, slice.targetPct])).toEqual([
      ['Banks', 80, 30],
      ['Capital Goods', 20, 20],
    ]);
    expect(result.stocks.map((stock) => stock.symbol)).toEqual(['COMB', 'HNB', 'JKH']);
    expect(result.hasTargets).toBe(true);
  });

  it('folds small sectors into Other and keeps colours tied to names', () => {
    const holdings = Array.from({ length: 10 }, (_, index) => ({ symbol: `S${index}`, sector: `Sector ${String.fromCharCode(74 - index)}`, value: 100 - index, targetPct: null }));
    const result = buildAllocation(holdings);
    expect(result.sectors).toHaveLength(MAX_SECTORS + 1);
    expect(result.sectors.at(-1)?.sector).toBe(OTHER_SECTOR);
    expect(result.sectors.at(-1)?.symbols).toEqual(['S7', 'S8', 'S9']);
    expect(new Set(result.sectors.map((slice) => slice.colorIndex)).size).toBe(MAX_SECTORS + 1);
    expect(result.hasTargets).toBe(false);
  });

  it('is empty when nothing has a value', () => {
    expect(buildAllocation([]).sectors).toEqual([]);
  });
});
