// Tests: "worth more than a T-bill?" per stock, and the Sri Lankan tax-year summary.
import { describe, expect, it } from 'vitest';
import { formatStockValue, stockValue } from '@/lib/fundamentals/value';
import { realizedSummary, RealizedTransaction, taxYearOf, taxYearRows } from '@/lib/performance/realized';

describe('stock value vs a T-bill', () => {
  it('compares the earnings yield with the T-bill and works out the Graham number', () => {
    const value = stockValue({ price: 50, epsTtm: 7.5, navPerShare: 60, dividendYieldPct: 6, tbillPct: 9 });
    expect(value.earningsYieldPct).toBeCloseTo(15);
    expect(value.premiumPts).toBeCloseTo(6);
    expect(value.tbillParityPrice).toBeCloseTo(83.33, 1);
    expect(value.grahamNumber).toBeCloseTo(Math.sqrt(22.5 * 7.5 * 60));
    expect(value.marginOfSafetyPct).toBeGreaterThan(0);
    expect(value.dividendYieldAfterTaxPct).toBeCloseTo(5.1);
    expect(value.level).toBe('better_than_tbill');
    expect(value.sentences[0]).toContain('6.0 points more for taking share risk');
  });

  it('says so when a share earns less than a T-bill', () => {
    const value = stockValue({ price: 300, epsTtm: 15, navPerShare: 80, dividendYieldPct: null, tbillPct: 9 });
    expect(value.level).toBe('worse_than_tbill');
    expect(value.marginOfSafetyPct).toBeLessThan(0);
  });

  it('handles loss-makers and a missing T-bill rate', () => {
    const lossMaker = stockValue({ price: 20, epsTtm: -1, navPerShare: 30, dividendYieldPct: null, tbillPct: 9 });
    expect(lossMaker.level).toBe('unknown');
    expect(lossMaker.grahamNumber).toBeNull();
    expect(lossMaker.sentences[0]).toContain('made a loss');
    const noTbill = stockValue({ price: 50, epsTtm: 5, navPerShare: null, dividendYieldPct: null, tbillPct: null });
    expect(noTbill.premiumPts).toBeNull();
    expect(noTbill.sentences[0]).toContain('Add your T-bill rate');
    expect(formatStockValue('JKH.N0000', noTbill)).toContain('JKH: worth more than a T-bill?');
  });
});

function trade(id: number, tradeDate: string, kind: RealizedTransaction['kind'], quantity: number | null, price: number | null, fees = 0, amount: number | null = null): RealizedTransaction {
  return { id, stockId: 1, symbol: 'JKH.N0000', tradeDate, kind, quantity, price, fees, amount, costBasis: null };
}

describe('Sri Lankan tax years', () => {
  it('runs from 1 April to 31 March', () => {
    expect(taxYearOf('2026-03-31')).toBe('2025/26');
    expect(taxYearOf('2026-04-01')).toBe('2026/27');
    expect(taxYearOf('2099-12-31')).toBe('2099/00');
  });

  it('groups dividends, profit and fees by tax year and works back the tax withheld', () => {
    const transactions = [
      trade(1, '2026-01-10', 'buy', 100, 100, 112),
      trade(2, '2026-03-20', 'dividend', null, null, 0, 850),
      trade(3, '2026-05-02', 'sell', 100, 130, 146),
    ];
    const rows = taxYearRows(realizedSummary(transactions, taxYearOf));
    expect(rows.map((row) => row.year)).toEqual(['2026/27', '2025/26']);
    const earlier = rows[1];
    expect(earlier.dividendsRs).toBe(850);
    expect(earlier.dividendsGrossRs).toBeCloseTo(1000);
    expect(earlier.dividendTaxRs).toBeCloseTo(150);
    expect(earlier.feesRs).toBe(112);
    expect(rows[0].realizedRs).toBeCloseTo(100 * 130 - 146 - 100 * 101.12);
    // The default stays calendar years.
    expect(realizedSummary(transactions).years.map((year) => year.year)).toEqual(['2026']);
  });
});
