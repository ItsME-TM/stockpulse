// Tests: the dashboard's one-line market summary and the master overview chart's series.
import { describe, expect, it } from 'vitest';
import { dayBreadth, holdingsValueByDate, oneLineBrief, overviewDays, rebaseWindow, shortDate } from '@/lib/market/overview';

describe('oneLineBrief', () => {
  it('puts the ASPI move, the S&P SL20 and breadth in one sentence', () => {
    const line = oneLineBrief({
      aspi: { date: '2026-12-11', value: 20967.19, changePct: 0.46, turnover: null },
      sl20: { date: '2026-12-11', value: 6041.18, changePct: 0.57, turnover: null },
      breadth: { rising: 128, falling: 87 },
    });
    expect(line).toBe('ASPI rose 0.46% to 20,967 on 11 Dec (S&P SL20 +0.57%), with 128 stocks up and 87 down.');
  });

  it('handles a fall, a missing SL20 and no breadth', () => {
    expect(oneLineBrief({ aspi: { date: '2026-01-05', value: 19000, changePct: -1.2, turnover: null }, sl20: null, breadth: null })).toBe('ASPI fell 1.20% to 19,000 on 5 Jan.');
    expect(oneLineBrief({ aspi: null, sl20: null, breadth: null })).toBeNull();
  });
});

describe('shortDate', () => {
  it('formats ISO dates', () => {
    expect(shortDate('2026-12-11')).toBe('11 Dec');
    expect(shortDate('2026-03-02', true)).toBe('2 Mar 2026');
  });
});

describe('dayBreadth', () => {
  it('counts stocks up and down between the two days', () => {
    const rows = [
      { stockId: 1, date: '2026-12-10', close: 10 },
      { stockId: 1, date: '2026-12-11', close: 11 },
      { stockId: 2, date: '2026-12-10', close: 10 },
      { stockId: 2, date: '2026-12-11', close: 9 },
      { stockId: 3, date: '2026-12-11', close: 5 }, // no prior close: ignored
    ];
    expect(dayBreadth(rows, '2026-12-11', '2026-12-10')).toEqual({ rising: 1, falling: 1 });
  });
});

describe('holdingsValueByDate', () => {
  it('carries the last close forward and waits until every holding has a price', () => {
    const values = holdingsValueByDate(
      ['2026-01-01', '2026-01-02', '2026-01-03'],
      [
        { quantity: 10, closes: [['2026-01-01', 5], ['2026-01-03', 6]] },
        { quantity: 2, closes: [['2026-01-02', 100]] },
      ],
    );
    expect(values).toEqual([null, 250, 260]);
  });
});

describe('rebaseWindow', () => {
  it('turns each line into % change from the start of the range', () => {
    const days = overviewDays(
      [
        { date: 'd1', value: 100, changePct: null, turnover: 1 },
        { date: 'd2', value: 110, changePct: null, turnover: 2 },
        { date: 'd3', value: 121, changePct: null, turnover: 3 },
      ],
      [
        { date: 'd2', value: 50, changePct: null, turnover: null },
        { date: 'd3', value: 45, changePct: null, turnover: null },
      ],
      [],
    );
    const { points, changes } = rebaseWindow(days, 2);
    expect(points.map((point) => point.aspi)).toEqual([0, 10]);
    expect(points.map((point) => point.sl20)).toEqual([0, -10]);
    expect(changes).toEqual({ aspi: 10, sl20: -10, holdings: null });
    expect(points[1].turnover).toBe(3);
  });
});
