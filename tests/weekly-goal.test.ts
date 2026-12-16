// Tests: the wealth goal maths and the weekly report.
import { describe, expect, it } from 'vitest';
import {
  annualisedPct,
  durationText,
  goalPlan,
  goalSummaryLine,
  monthsToGoal,
  projectValue,
  ratesFromPerformance,
  requiredMonthly,
} from '@/lib/performance/goal';
import { buildWeeklyBlocks, journalDueThisWeek, weekFromCloses } from '@/lib/notify/weekly';
import { JournalEntry } from '@/lib/performance/journal';
import { formatGoal } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';
import { toPlainText } from '@/lib/telegram/layout';

describe('goal maths', () => {
  it('compounds monthly saving', () => {
    expect(projectValue(1000, 0, 12, 12)).toBeCloseTo(1120, 6);
    expect(projectValue(0, 100, 0, 12)).toBe(1200);
    // the money needed each month reaches the goal exactly
    const monthly = requiredMonthly(1_000_000, 10, 5_000_000, 60);
    expect(projectValue(1_000_000, monthly, 10, 60)).toBeCloseTo(5_000_000, 0);
    expect(requiredMonthly(10_000_000, 10, 5_000_000, 60)).toBe(0);
  });

  it('counts months to the goal', () => {
    expect(monthsToGoal(0, 100, 0, 1200)).toBe(12);
    expect(monthsToGoal(5_000, 0, 10, 1_000)).toBe(0);
    expect(monthsToGoal(1_000, 0, 0, 2_000)).toBeNull();
    expect(durationText(51)).toBe('4 years 3 months');
    expect(durationText(12)).toBe('1 year');
    expect(durationText(null)).toBe('not within 50 years');
  });

  it('only turns 3+ months of returns into a yearly figure', () => {
    expect(annualisedPct(5, 30)).toBeNull();
    expect(annualisedPct(21, 730)).toBeCloseTo(10, 6);
    const rates = ratesFromPerformance({ portfolioPct: 21, aspiPct: 10.25, days: 730 }, 9, 15);
    expect(rates.map((rate) => rate.label)).toEqual(['Your expected return', 'Your real return so far', 'ASPI over the same time', 'T-bill (no risk)']);
    expect(rates[2].yearlyPct).toBeCloseTo(5, 6);
  });

  it('says whether you are on track', () => {
    const goal = { goalRs: 5_000_000, years: 5, monthlyRs: 50_000, expectedPct: null };
    const onTrack = goalSummaryLine(goal, 1_000_000, [{ label: 'Your real return so far', yearlyPct: 12 }])!;
    expect(onTrack).toContain('on track for your 5-year plan');
    const behind = goalSummaryLine({ ...goal, monthlyRs: 10_000 }, 1_000_000, [{ label: 'T-bill (no risk)', yearlyPct: 8 }])!;
    expect(behind).toContain('behind your 5-year plan');
    expect(behind).toContain('a month');
    expect(goalPlan({ startRs: 0, monthlyRs: 100, goalRs: 1200, years: 1, rates: [{ label: 'x', yearlyPct: 0 }] })[0]).toMatchObject({ valueAtEnd: 1200, monthsToGoal: 12 });
  });

  it('answers /goal', () => {
    expect(COMMANDS.some((command) => command.name === 'goal')).toBe(true);
    expect(formatGoal(null, 0, [])).toContain('No goal set yet');
    const text = toPlainText(formatGoal({ goalRs: 5_000_000, years: 5, monthlyRs: 50_000, expectedPct: 12 }, 1_000_000, [{ label: 'Your expected return', yearlyPct: 12 }]));
    expect(text).toContain('▸ Your expected return (12.0%)\n   ');
    expect(text).toContain('Goal in ');
  });
});

describe('weekly report', () => {
  const closes = new Map<number, [string, number][]>([
    [1, [['2026-11-20', 20], ['2026-11-27', 22]]],
    [2, [['2026-11-19', 100], ['2026-11-20', 100], ['2026-11-27', 95]]],
  ]);
  const holdings = [
    { stockId: 1, symbol: 'JKH.N0000', quantity: 1000 },
    { stockId: 2, symbol: 'COMB.N0000', quantity: 100 },
  ];

  it('compares the holdings with last week', () => {
    const week = weekFromCloses(holdings, closes, '2026-11-21');
    expect(week.valueWeekAgo).toBe(30_000);
    expect(week.valueNow).toBe(31_500);
    expect(week.movers.map((mover) => mover.symbol)).toEqual(['JKH.N0000', 'COMB.N0000']);
    expect(week.movers[0].weekPct).toBeCloseTo(10, 6);
  });

  it('lists trades that hit their 1-month mark this week', () => {
    const entry: JournalEntry = {
      trade: { id: 1, symbol: 'JKH.N0000', stockId: 1, tradeDate: '2026-10-25', kind: 'buy', price: 20, notes: 'cheap vs peers', targetPrice: null, stopPrice: null },
      signalThen: null,
      horizons: [
        { label: '1 month', stockPct: 8, aspiPct: 2 },
        { label: '3 months', stockPct: null, aspiPct: null },
        { label: '6 months', stockPct: null, aspiPct: null },
      ],
      nowPct: 10,
      targetHit: false,
      stopHit: false,
      verdict: 'Ahead of the market so far.',
    };
    const due = journalDueThisWeek([entry], '2026-11-22', '2026-11-28');
    expect(due).toEqual(['JKH buy on 2026-10-25, 1 month later: +8.00% (ASPI +2.00%). Your reason: "cheap vs peers". Ahead of the market so far.']);
    expect(journalDueThisWeek([entry], '2026-12-01', '2026-12-07')).toEqual([]);
  });

  it('builds the message blocks, skipping empty sections', () => {
    const blocks = buildWeeklyBlocks({
      weekEnd: '2026-11-28',
      valueNow: 31_500,
      valueWeekAgo: 30_000,
      aspiWeekPct: 2,
      movers: [
        { symbol: 'JKH.N0000', weekPct: 10 },
        { symbol: 'COMB.N0000', weekPct: -5 },
      ],
      brokenRules: [],
      comingUp: [{ date: '2026-12-02', text: 'MELS goes ex-dividend' }],
      journalDue: [],
      directorDealings: [],
      goalLine: 'Goal Rs 5,000,000: on track.',
    });
    expect(blocks[1]).toBe('Your holdings: +5.00% (+Rs 1,500). ASPI +2.00%: you are ahead of the market by 3.0 points.');
    expect(blocks[2]).toBe('Best: JKH +10.00%\nWorst: COMB -5.00%');
    expect(blocks.some((block) => block.startsWith('⚠️'))).toBe(false);
    expect(blocks).toContain('📅 Next two weeks\n• 2026-12-02: MELS goes ex-dividend');
    expect(blocks).toContain('🎯 Goal Rs 5,000,000: on track.');
  });
});
