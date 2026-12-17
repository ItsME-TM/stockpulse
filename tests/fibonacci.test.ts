// Tests: Fibonacci retracement levels for the stock chart, and the 200-day average.
import { describe, expect, it } from 'vitest';
import { fibRetracement } from '@/lib/indicators/fibonacci';
import { technicalSeries } from '@/lib/indicators/series';

describe('fibRetracement', () => {
  it('measures down from the high after a rise', () => {
    const fib = fibRetracement([100, 90, 95, 120, 110]);
    expect(fib?.direction).toBe('up');
    expect(fib?.levels.map((level) => level.label)).toEqual(['0%', '23.6%', '38.2%', '50%', '61.8%', '78.6%', '100%']);
    expect(fib?.levels[0].price).toBe(120);
    expect(fib?.levels[3].price).toBe(105);
    expect(fib?.levels[4].price).toBeCloseTo(101.46);
    expect(fib?.levels[6].price).toBe(90);
  });

  it('measures up from the low after a fall, skipping days with no price', () => {
    const fib = fibRetracement([120, 130, 100, null, 105]);
    expect(fib?.direction).toBe('down');
    expect(fib?.levels[0].price).toBe(100);
    expect(fib?.levels[2].price).toBeCloseTo(111.46);
    expect(fib?.levels[6].price).toBe(130);
  });

  it('gives nothing when there is no move to measure', () => {
    expect(fibRetracement([])).toBeNull();
    expect(fibRetracement([null, 3])).toBeNull();
    expect(fibRetracement([5, 5, 5])).toBeNull();
  });
});

describe('technicalSeries 200-day average', () => {
  const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ date: `d${String(index).padStart(3, '0')}`, close: index + 1, volume: null }));

  it('is empty until there are 200 days, then the plain average', () => {
    const points = technicalSeries(rows(210));
    expect(points[198].sma200).toBeNull();
    expect(points[199].sma200).toBeCloseTo(100.5); // average of 1..200
    expect(points[209].sma200).toBeCloseTo(110.5);
  });

  it('stays empty for a stock with less history', () => {
    expect(technicalSeries(rows(150)).every((point) => point.sma200 === null)).toBe(true);
  });
});
