// Tests: the app health check and market breadth.
import { describe, expect, it } from 'vitest';
import { checkHealth, expectedPriceDate, formatHealth, HealthInput, PRICES_READY_MINUTES } from '@/lib/health/health';
import { breadthLine, formatBreadth, marketBreadth } from '@/lib/market/breadth';
import { StockSeries } from '@/lib/backtest/engine';
import { addDays } from '@/lib/dates';
import { buildDigestBlocks } from '@/lib/notify/digest';

const FRIDAY = '2026-11-27';
const SATURDAY = '2026-11-28';
const MONDAY = '2026-11-30';
const NOW_MS = Date.parse('2026-11-27T12:00:00Z'); // 17:30 SLT

function healthInput(overrides: Partial<HealthInput> = {}): HealthInput {
  return {
    today: FRIDAY,
    minutesOfDay: PRICES_READY_MINUTES + 60,
    nowMs: NOW_MS,
    holidays: new Set(),
    latestPriceDate: FRIDAY,
    runs: [],
    llmUsed: 100,
    llmBudget: 600,
    newestNewsAt: '2026-11-27T10:00:00Z',
    ...overrides,
  };
}

describe('expected price date', () => {
  it('expects today after 16:30 on a trading day, else the trading day before', () => {
    expect(expectedPriceDate(FRIDAY, PRICES_READY_MINUTES, new Set())).toBe(FRIDAY);
    expect(expectedPriceDate(FRIDAY, PRICES_READY_MINUTES - 1, new Set())).toBe('2026-11-26');
    expect(expectedPriceDate(SATURDAY, 600, new Set())).toBe(FRIDAY);
    expect(expectedPriceDate(MONDAY, 600, new Set())).toBe(FRIDAY);
    expect(expectedPriceDate(MONDAY, 600, new Set([FRIDAY]))).toBe('2026-11-26');
  });
});

describe('health check', () => {
  it('is all good when everything is fresh', () => {
    const report = checkHealth(healthInput({ runs: [{ job: 'notify', status: 'ok', startedAt: '2026-11-27T11:30:00Z', error: null }] }));
    expect(report.problems).toEqual([]);
    expect(formatHealth(report)).toContain('all good');
  });

  it('reports stale prices, used-up AI calls and old news', () => {
    const report = checkHealth(healthInput({ latestPriceDate: '2026-11-25', llmUsed: 600, newestNewsAt: '2026-11-25T10:00:00Z' }));
    expect(report.problems[0]).toBe('Closing prices stop at 2026-11-25, but 2026-11-27 should be in by now. Check the market-data job (Admin → Market data).');
    expect(report.problems.some((line) => line.includes('daily allowance'))).toBe(true);
    expect(report.problems.some((line) => line.includes('No new news for 50 hours'))).toBe(true);
  });

  it('reports only jobs whose newest run failed or was cut off', () => {
    const runs = [
      { job: 'market-data', status: 'error', startedAt: '2026-11-27T09:45:00Z', error: 'CSE timeout' },
      { job: 'market-data', status: 'ok', startedAt: '2026-11-27T10:00:00Z', error: null }, // recovered
      { job: 'summarize', status: 'error', startedAt: '2026-11-27T10:05:00Z', error: 'all models failed' },
      { job: 'analyze-stocks', status: 'running', startedAt: '2026-11-27T10:30:00Z', error: null }, // 90 minutes ago
      { job: 'notify', status: 'running', startedAt: '2026-11-27T11:55:00Z', error: null }, // still going
    ];
    const report = checkHealth(healthInput({ runs }));
    expect(report.problems).toEqual([
      'The analyze-stocks job started at 16:00 and never finished (probably cut off at the 60-second limit).',
      'The summarize job failed at 15:35: all models failed',
    ]);
  });

  it('adds a health block to the digest only when something is wrong', () => {
    const base = { mode: 'evening' as const, date: FRIDAY, brief: null, holdings: [], watchlist: [], macroEvents: [], activity: [] };
    expect(buildDigestBlocks({ ...base, healthProblems: [] }).some((block) => block.includes('App health'))).toBe(false);
    expect(buildDigestBlocks({ ...base, healthProblems: ['The summarize job failed'] })[1]).toContain('⚠️ App health: needs a look');
  });
});

function stock(stockId: number, closes: number[], lastVolume = 1000): StockSeries {
  return {
    stockId,
    symbol: `S${stockId}.N0000`,
    points: closes.map((close, index) => [addDays('2026-01-01', index), close, index === closes.length - 1 ? lastVolume : 1000] as [string, number, number]),
  };
}

describe('market breadth', () => {
  const long = (end: number) => [...Array.from({ length: 209 }, () => 100), end];
  const stocks = [
    stock(1, long(130)), // up, above both averages, new high
    stock(2, long(105)), // up
    stock(3, long(70)), // down, new low
    stock(4, long(100), 0), // no trade on the day
    stock(5, [100, 101]), // too little history for the averages, up
  ];
  const lastDate = addDays('2026-01-01', 209);

  it('counts rising, falling, averages and new highs', () => {
    const breadth = marketBreadth({ stocks, turnover: [], aspi: [] });
    expect(breadth?.date).toBe(lastDate);
    expect(breadth?.traded).toBe(3); // stock 5 ends a different day, stock 4 had no volume
    expect([breadth?.rising, breadth?.falling]).toEqual([2, 1]);
    expect(breadth?.aboveAverage.find((count) => count.days === 200)).toEqual({ days: 200, above: 2, counted: 4, pct: 50 });
    expect([breadth?.newHighs, breadth?.newLows]).toEqual([2, 1]); // the flat stock is neither
  });

  it('spots a narrow rally and compares turnover with its average', () => {
    const turnover: [string, number][] = [...Array.from({ length: 20 }, (_, index) => [addDays(lastDate, index - 20), 1_000_000_000] as [string, number]), [lastDate, 1_500_000_000]];
    const aspi: [string, number][] = [[addDays(lastDate, -1), 20000], [lastDate, 20200]];
    const fallers = [stock(1, long(90)), stock(2, long(95)), stock(3, long(101))];
    const breadth = marketBreadth({ stocks: fallers, turnover, aspi });
    expect(breadth?.verdict.startsWith('Narrow: the ASPI rose but most stocks fell')).toBe(true);
    expect(breadth?.turnoverVsAveragePct).toBeCloseTo(50);
    expect(breadthLine(breadth!)).toContain('1 up, 2 down of 3 traded');
    expect(formatBreadth(null)).toContain('No market breadth yet');
  });

  it('has nothing to say without prices', () => {
    expect(marketBreadth({ stocks: [], turnover: [], aspi: [] })).toBeNull();
  });
});
