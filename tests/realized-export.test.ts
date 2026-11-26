// Tests: realised profit and the CSV exports.
import { describe, expect, it } from 'vitest';
import { realizedSummary, RealizedTransaction, unrealizedRs } from '@/lib/performance/realized';
import { csvCell, toCsv } from '@/lib/export/csv';
import { parseHoldingsCsv } from '@/lib/portfolio/csv';

function row(partial: Partial<RealizedTransaction> & Pick<RealizedTransaction, 'id' | 'kind' | 'tradeDate'>): RealizedTransaction {
  return { stockId: 1, symbol: 'JKH.N0000', quantity: null, price: null, fees: 0, amount: null, costBasis: null, ...partial };
}

describe('realized profit', () => {
  it('uses the real cost of the opening position and the cost saved with each sell', () => {
    const summary = realizedSummary([
      row({ id: 1, kind: 'opening', tradeDate: '2025-12-01', quantity: 1000, price: 25, costBasis: 18 }), // paid 18, tracking started at 25
      row({ id: 2, kind: 'sell', tradeDate: '2026-02-10', quantity: 400, price: 30, fees: 134.4, costBasis: 18 }),
      row({ id: 3, kind: 'dividend', tradeDate: '2026-03-01', amount: 900 }),
    ]);
    // 400 x 30 - 134.40 - 400 x 18
    expect(summary.sells[0]).toMatchObject({ transactionId: 2, profitRs: 4665.6, estimated: false });
    expect(summary.realizedRs).toBeCloseTo(4665.6, 6);
    expect(summary.dividendsRs).toBe(900);
    expect(summary.years).toEqual([{ year: '2026', realizedRs: 4665.6, dividendsRs: 900, feesRs: 134.4, sells: 1 }]);
  });

  it('works the cost out from the history when it was not saved', () => {
    const summary = realizedSummary([
      row({ id: 1, kind: 'buy', tradeDate: '2025-05-01', quantity: 100, price: 10, fees: 10 }), // avg cost 10.10
      row({ id: 2, kind: 'buy', tradeDate: '2025-06-01', quantity: 100, price: 12, fees: 10 }), // avg cost 11.10
      row({ id: 3, kind: 'sell', tradeDate: '2026-01-15', quantity: 200, price: 15, fees: 30 }),
    ]);
    expect(summary.sells[0].costPerShare).toBeCloseTo(11.1, 6);
    expect(summary.sells[0].profitRs).toBeCloseTo(200 * 15 - 30 - 200 * 11.1, 6);
    expect(summary.sells[0].estimated).toBe(true);
    expect(summary.years.map((year) => year.year)).toEqual(['2026', '2025']);
    expect(summary.feesRs).toBe(50);
  });

  it('counts paper profit only where a price is known', () => {
    expect(unrealizedRs([{ quantity: 100, avgCost: 10, price: 12 }, { quantity: 50, avgCost: 20, price: null }])).toBe(200);
  });
});

describe('CSV export', () => {
  it('quotes, escapes and defuses formulas', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('has, comma')).toBe('"has, comma"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n');
  });

  it('writes holdings the Portfolio import can read back', () => {
    const text = toCsv(['symbol', 'quantity', 'avg_cost', 'target_pct'], [['JKH.N0000', 1000, 18.5, 20], ['COMB.N0000', 200, 95, null]]);
    const parsed = parseHoldingsCsv(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.holdings).toEqual([
      { symbol: 'JKH.N0000', quantity: 1000, avgCost: 18.5 },
      { symbol: 'COMB.N0000', quantity: 200, avgCost: 95 },
    ]);
  });
});
