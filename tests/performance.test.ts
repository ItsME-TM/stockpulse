// Tests: trades on a holding and your return vs the benchmarks.
import { describe, expect, it } from 'vitest';
import { applyTrade, reverseTrade, TradeError } from '@/lib/performance/holdings';
import { computePerformance, tbillReturnPct, TransactionRow } from '@/lib/performance/returns';

describe('trades on a holding', () => {
  it('averages the cost of a new buy, fees included', () => {
    const holding = applyTrade({ quantity: 100, avgCost: 10 }, { kind: 'buy', quantity: 100, price: 20, fees: 22 });
    expect(holding).toEqual({ quantity: 200, avgCost: 15.11 });
  });

  it('keeps the average cost on a sell and removes the holding when all are sold', () => {
    expect(applyTrade({ quantity: 100, avgCost: 10 }, { kind: 'sell', quantity: 40, price: 30, fees: 5 })).toEqual({ quantity: 60, avgCost: 10 });
    expect(applyTrade({ quantity: 100, avgCost: 10 }, { kind: 'sell', quantity: 100, price: 30, fees: 5 })).toBeNull();
    expect(() => applyTrade({ quantity: 10, avgCost: 10 }, { kind: 'sell', quantity: 11, price: 30, fees: 0 })).toThrow(TradeError);
  });

  it('undoes a buy exactly', () => {
    const buy = { kind: 'buy' as const, quantity: 100, price: 20, fees: 22 };
    const after = applyTrade({ quantity: 100, avgCost: 10 }, buy);
    const undone = reverseTrade(after, buy);
    expect(undone?.quantity).toBe(100);
    expect(undone?.avgCost).toBeCloseTo(10);
  });
});

function row(overrides: Partial<TransactionRow>): TransactionRow {
  return { stockId: 1, tradeDate: '2026-11-24', kind: 'opening', quantity: 100, price: 10, fees: 0, amount: null, ...overrides };
}

describe('return vs benchmarks', () => {
  const aspi: [string, number][] = [
    ['2026-11-24', 1000],
    ['2026-11-25', 1010],
    ['2026-11-26', 1020],
  ];
  const tradingDates = aspi.map(([date]) => date);

  it('measures the portfolio and the ASPI from the same start', () => {
    const closes = new Map([[1, [['2026-11-24', 10], ['2026-11-25', 11], ['2026-11-26', 12]] as [string, number][]]]);
    const result = computePerformance({ transactions: [row({})], closes, aspi, tradingDates, tbillRatePct: 10 });
    expect(result?.portfolioPct).toBeCloseTo(20);
    expect(result?.aspiPct).toBeCloseTo(2);
    expect(result?.gainRs).toBeCloseTo(200);
    expect(result?.tbillPct).toBeCloseTo(tbillReturnPct(10, 2));
  });

  it('is not fooled by new money added after a rise', () => {
    // Price goes 10 -> 11 (+10%), then 200 more shares are bought at 11, then flat: still +10%, not more.
    const closes = new Map([[1, [['2026-11-24', 10], ['2026-11-25', 11], ['2026-11-26', 11]] as [string, number][]]]);
    const transactions = [row({}), row({ tradeDate: '2026-11-26', kind: 'buy', quantity: 200, price: 11 })];
    const result = computePerformance({ transactions, closes, aspi, tradingDates, tbillRatePct: null });
    expect(result?.portfolioPct).toBeCloseTo(10);
    expect(result?.invested).toBe(1000 + 2200);
    expect(result?.currentValue).toBe(3300);
    expect(result?.tbillPct).toBeNull();
  });

  it('counts dividends and sale proceeds as part of the return', () => {
    const closes = new Map([[1, [['2026-11-24', 10], ['2026-11-25', 10], ['2026-11-26', 10]] as [string, number][]]]);
    const transactions = [
      row({}),
      row({ tradeDate: '2026-11-25', kind: 'dividend', quantity: null, price: null, amount: 50 }),
      row({ tradeDate: '2026-11-26', kind: 'sell', quantity: 100, price: 10, fees: 0 }),
    ];
    const result = computePerformance({ transactions, closes, aspi, tradingDates, tbillRatePct: null });
    expect(result?.portfolioPct).toBeCloseTo(5);
    expect(result?.gainRs).toBeCloseTo(50);
    expect(result?.currentValue).toBe(0);
  });

  it('has nothing to show before tracking starts', () => {
    expect(computePerformance({ transactions: [], closes: new Map(), aspi, tradingDates, tbillRatePct: null })).toBeNull();
  });
});
