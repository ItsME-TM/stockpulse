// Tests: holdings CSV import and the accuracy scorecard maths.
import { describe, expect, it } from 'vitest';
import { parseHoldingsCsv } from '@/lib/portfolio/csv';
import { confidenceBucket, groupBy, OutcomeRow } from '@/lib/scoring/accuracy';

describe('parseHoldingsCsv', () => {
  it('parses a typical export', () => {
    const result = parseHoldingsCsv('Security,Quantity,Avg Cost,Last Price\nJKH.N0000,100,"1,200.50",210\nCOMB.N0000,50,95,100');
    expect(result.errors).toEqual([]);
    expect(result.holdings).toEqual([
      { symbol: 'JKH.N0000', quantity: 100, avgCost: 1200.5 },
      { symbol: 'COMB.N0000', quantity: 50, avgCost: 95 },
    ]);
  });

  it('reports bad rows and missing columns', () => {
    expect(parseHoldingsCsv('Security,Quantity,Avg Cost\nJKH,abc,10').errors).toHaveLength(1);
    expect(parseHoldingsCsv('a,b\n1,2').errors[0]).toMatch(/Could not find/);
  });
});

describe('accuracy aggregation', () => {
  const rows: OutcomeRow[] = [
    { signal: 'BUY', confidence: 0.8, model: 'm', symbol: 'A', ret_5d: 4, ret_20d: 6, aspi_ret_5d: 1, hit_5d: true, hit_20d: true },
    { signal: 'BUY', confidence: 0.4, model: 'm', symbol: 'B', ret_5d: -2, ret_20d: null, aspi_ret_5d: 1, hit_5d: false, hit_20d: null },
  ];

  it('computes hit rate and average return per signal', () => {
    const [buy] = groupBy(rows, (row) => row.signal);
    expect(buy).toMatchObject({ label: 'BUY', count: 2, hitRate5d: 50, avgReturn5d: 1, avgAspi5d: 1, hitRate20d: 100 });
  });

  it('buckets confidence', () => {
    expect(confidenceBucket(0.8)).toBe('high (0.7+)');
    expect(confidenceBucket(0.3)).toBe('low (<0.5)');
  });
});
