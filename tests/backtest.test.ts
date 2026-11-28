// Tests for the strategy backtester on made-up prices where the right answer is obvious.
import { describe, expect, it } from 'vitest';
import { rebalanceDates, runBacktest, StockSeries } from '@/lib/backtest/engine';

// Weekdays from 2026-01-01, as YYYY-MM-DD.
function tradingDays(count: number): string[] {
  const days: string[] = [];
  let time = Date.parse('2026-01-01');
  while (days.length < count) {
    const day = new Date(time).getUTCDay();
    if (day !== 0 && day !== 6) days.push(new Date(time).toISOString().slice(0, 10));
    time += 86_400_000;
  }
  return days;
}

const DAYS = tradingDays(200);
const VOLUME = 1_000_000; // plenty of turnover

function stock(stockId: number, symbol: string, priceOn: (index: number) => number, volume = VOLUME): StockSeries {
  return { stockId, symbol, points: DAYS.map((date, index) => [date, priceOn(index), volume]) };
}

const rising = stock(1, 'UP', (index) => 10 * Math.pow(1.002, index));
const flat = stock(2, 'FLAT', (index) => 10 + (index % 2) * 0.01);
const falling = stock(3, 'DOWN', (index) => 10 * Math.pow(0.998, index));
const flatAspi: [string, number][] = DAYS.map((date) => [date, 10_000]);

describe('rebalanceDates', () => {
  it('takes the first trading day of each month, or every third month', () => {
    expect(rebalanceDates(['2026-01-02', '2026-01-05', '2026-02-02', '2026-03-02', '2026-04-01'], '2026-01-01', 'monthly')).toEqual(['2026-01-02', '2026-02-02', '2026-03-02', '2026-04-01']);
    expect(rebalanceDates(['2026-01-02', '2026-02-02', '2026-03-02', '2026-04-01'], '2026-01-01', 'quarterly')).toEqual(['2026-01-02', '2026-04-01']);
  });
});

describe('runBacktest', () => {
  const base = { aspi: flatAspi, dividends: new Map(), topN: 1, rebalance: 'monthly' as const, capitalRs: 1_000_000 };

  it('momentum picks the rising stock and beats a flat market', () => {
    const result = runBacktest({ ...base, stocks: [rising, flat, falling], strategy: 'momentum' })!;
    expect(result.rebalances.every((rebalance) => rebalance.picks[0] === 'UP')).toBe(true);
    expect(result.totalReturnPct).toBeGreaterThan(10);
    expect(result.aspiReturnPct).toBe(0);
  });

  it('starts only after enough history and pays fees on the first buy', () => {
    const result = runBacktest({ ...base, stocks: [rising], strategy: 'momentum' })!;
    expect(result.startDate >= DAYS[63]).toBe(true);
    expect(result.feesRs).toBeCloseTo(1_000_000 / 1.0112 * 0.0112, 0);
  });

  it('low volatility prefers the calm stock over the wild one', () => {
    const wild = stock(4, 'WILD', (index) => 10 * (index % 2 === 0 ? 1.08 : 0.93));
    const calm = stock(5, 'CALM', (index) => 10 * (index % 2 === 0 ? 1.005 : 0.995));
    const result = runBacktest({ ...base, stocks: [wild, calm], strategy: 'low_volatility' })!;
    expect(result.rebalances[0].picks).toEqual(['CALM']);
  });

  it('skips stocks too thin to buy', () => {
    const thinRising = stock(6, 'THIN', (index) => 10 * Math.pow(1.003, index), 10); // Rs ~100 a day
    const result = runBacktest({ ...base, stocks: [thinRising, rising], strategy: 'momentum' })!;
    expect(result.rebalances[0].picks).toEqual(['UP']);
    expect(result.rebalances[0].skippedThin).toBe(1);
  });

  it('dividend yield picks the payer and counts the dividend after tax', () => {
    const payer = stock(7, 'PAY', () => 10);
    // paid before the first pick (so it can be known then) and again while held
    const dividends = new Map([[7, [[DAYS[5], 1], [DAYS[150], 1]] as [string, number][]]]);
    const result = runBacktest({ ...base, stocks: [payer, flat], dividends, strategy: 'dividend_yield' })!;
    expect(result.rebalances[0].picks).toEqual(['PAY']);
    // about 98,900 shares x Rs 1 x 85%
    expect(result.dividendsRs).toBeGreaterThan(80_000);
  });

  it('tracks the worst fall from a peak', () => {
    const crash = stock(8, 'CRASH', (index) => (index < 120 ? 10 * Math.pow(1.003, index) : 5));
    const result = runBacktest({ ...base, stocks: [crash], strategy: 'momentum' })!;
    expect(result.maxDrawdownPct).toBeLessThan(-40);
  });

  it('never uses a dividend before it is paid', () => {
    const payer = stock(7, 'PAY', () => 10);
    const dividends = new Map([[7, [[DAYS[30], 1]] as [string, number][]]]);
    const result = runBacktest({ ...base, stocks: [payer], dividends, strategy: 'dividend_yield' })!;
    expect(result.rebalances[0].picks).toEqual([]); // first pick on day 20: nothing paid yet
  });

  it('needs enough history to start', () => {
    expect(runBacktest({ ...base, aspi: flatAspi.slice(0, 30), stocks: [rising], strategy: 'momentum' })).toBeNull();
  });
});
