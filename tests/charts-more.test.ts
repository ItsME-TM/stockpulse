// Tests: single quarters from year-to-date reports, dividends received by month, big holders over time, breadth history.
import { describe, expect, it } from 'vitest';
import { quarterlyResults } from '@/lib/fundamentals/quarters';
import { receivedByMonth, receivedSince } from '@/lib/events/received';
import { holderHistory } from '@/lib/whales/history';
import { breadthHistory } from '@/lib/market/breadth';

const report = (period_end: string, months: number, revenue: number, revenuePrior: number, profit: number, profitPrior: number) => ({
  period_end,
  months,
  revenue_cumulative: revenue,
  revenue_cumulative_prior: revenuePrior,
  profit_cumulative: profit,
  profit_cumulative_prior: profitPrior,
});

describe('quarterlyResults', () => {
  it('splits year-to-date figures into single quarters', () => {
    const quarters = quarterlyResults([
      report('2026-06-30', 3, 100, 80, 10, 8),
      report('2026-09-30', 6, 220, 170, 18, 20),
      report('2026-12-31', 9, 300, 260, 30, 25),
    ]);
    expect(quarters.map((q) => [q.label, q.revenue, q.revenuePrior, q.profit, q.profitPrior])).toEqual([
      ['Jun 26', 100, 80, 10, 8],
      ['Sep 26', 120, 90, 8, 12],
      ['Dec 26', 80, 90, 12, 5],
    ]);
  });

  it('skips a quarter when the earlier report of that year is missing', () => {
    const quarters = quarterlyResults([report('2026-09-30', 6, 220, 170, 18, 20), report('2026-12-31', 9, 300, 260, 30, 25)]);
    expect(quarters.map((q) => q.label)).toEqual(['Dec 26']);
  });
});

describe('receivedByMonth', () => {
  it('adds up dividends per month for the last 12 months', () => {
    const months = receivedByMonth(
      [
        { trade_date: '2026-12-02', amount: 500 },
        { trade_date: '2026-12-20', amount: 250 },
        { trade_date: '2026-01-15', amount: 100 },
        { trade_date: '2025-12-31', amount: 999 }, // too old
      ],
      '2026-12-12',
    );
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ month: '2026-01', amountRs: 100 });
    expect(months[11]).toEqual({ month: '2026-12', amountRs: 750 });
    expect(receivedSince('2026-12-12')).toBe('2026-01-01');
  });
});

describe('holderHistory', () => {
  it('follows today’s biggest holders back through older lists', () => {
    const history = holderHistory([
      { as_of: '2025-12-31', holder_key: 'a', holder_name: 'A Ltd', pct: 20 },
      { as_of: '2026-06-30', holder_key: 'a', holder_name: 'A Ltd', pct: 22 },
      { as_of: '2026-06-30', holder_key: 'b', holder_name: 'B Fund', pct: 5 },
    ]);
    expect(history?.holders.map((h) => [h.name, h.firstPct, h.latestPct])).toEqual([
      ['A Ltd', 20, 22],
      ['B Fund', 5, 5],
    ]);
    expect(history?.points[0]).toEqual({ date: '2025-12-31', h0: 20, h1: null });
  });

  it('needs at least two lists', () => {
    expect(holderHistory([{ as_of: '2026-06-30', holder_key: 'a', holder_name: 'A', pct: 1 }])).toBeNull();
  });
});

describe('breadthHistory', () => {
  it('counts risers and fallers per day and keeps a running total', () => {
    const stocks = [
      { stockId: 1, symbol: 'A', points: [['2026-01-01', 10, 1], ['2026-01-02', 11, 1], ['2026-01-03', 12, 1]] as [string, number, number][] },
      { stockId: 2, symbol: 'B', points: [['2026-01-01', 10, 1], ['2026-01-02', 9, 1], ['2026-01-03', 9, 0]] as [string, number, number][] },
    ];
    const history = breadthHistory(stocks, [['2026-01-03', 100]]);
    expect(history.map((day) => [day.date, day.rising, day.falling, day.advanceDecline, day.aspi])).toEqual([
      ['2026-01-01', 0, 0, 0, null],
      ['2026-01-02', 1, 1, 0, null],
      ['2026-01-03', 1, 0, 1, 100],
    ]);
    expect(history[2].above50Pct).toBeNull(); // not enough days for a 50-day average
  });
});
