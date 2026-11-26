// Tests: the idea finder and the event studies.
import { describe, expect, it } from 'vitest';
import { findIdeas, IdeaContext, ideaLine } from '@/lib/ideas/ideas';
import { evidenceSentence, runStudies, studyVerdict, StudyRow } from '@/lib/evidence/studies';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { formatEvidence, formatIdeas } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';

function row(id: number, symbol: string, overrides: Partial<ScreenerRow> = {}): ScreenerRow {
  return {
    id, symbol, name: symbol, sector: 'Banks', board: null, price: 100, changePct: null, marketCap: 1e10, pe: 10, pbv: 1.2, epsTtm: 10,
    epsBasis: null, navPerShare: null, roePct: 10, profitGrowthPct: 5, revenueGrowthPct: null, dividendYieldPct: 3, debtToEquity: null,
    betaAspi: 1, fromHighPct: null, turnoverYtd: null, periodEnd: null, stale: false, sourceUrl: null, figuresSource: null,
    figuresUpdated: null, onTradingView: true, ...overrides,
  };
}

function context(overrides: Partial<IdeaContext> = {}): IdeaContext {
  return {
    sectorAverages: new Map([['Banks', { medianPe: 10, medianPbv: 1, count: 12 }]]),
    dealings: new Map(),
    sectorMonthPct: new Map([['banks', 3]]),
    signals: new Map(),
    riskFlagged: new Set(),
    dailyTurnoverRs: new Map([[1, 5e6], [2, 5e6], [3, 5e6], [4, 2e5]]),
    heldIds: new Set(),
    ...overrides,
  };
}

describe('idea list', () => {
  it('needs several good signs, enough trading and no pump-and-dump flag', () => {
    const rows = [
      row(1, 'GOOD.N0000', { pe: 6, roePct: 18, profitGrowthPct: 30 }), // cheap + quality + growth + sector rising
      row(2, 'ONLYCHEAP.N0000', { pe: 6, roePct: 5, profitGrowthPct: 0 }), // cheap + sector rising = 3 points < 4
      row(3, 'FLAGGED.N0000', { pe: 6, roePct: 18, profitGrowthPct: 30 }),
      row(4, 'THIN.N0000', { pe: 6, roePct: 18, profitGrowthPct: 30 }), // trades too little
    ];
    const ideas = findIdeas(rows, context({ riskFlagged: new Set([3]) }));
    expect(ideas.map((idea) => idea.symbol)).toEqual(['GOOD.N0000']);
    expect(ideas[0].score).toBe(6);
    expect(ideas[0].reasons[0]).toBe('Cheap for its profit: P/E 6.0 vs 10.0 for its sector');
  });

  it('subtracts warning signs and adds the evidence lines', () => {
    const rows = [row(1, 'MIX.N0000', { pe: 6, roePct: 18, profitGrowthPct: 30 })];
    const dealings = new Map([[1, { stockId: 1, symbol: 'MIX.N0000', boughtValue: 0, soldValue: 5e6, netValue: -5e6, purchases: 0, sales: 2, lastDate: null, lean: 'selling' as const }]]);
    const evidence = new Map([['results_strong', 'Past cases on the CSE: typical +2.0% vs the ASPI']]);
    const [idea] = findIdeas(rows, context({ dealings, evidence, signals: new Map([[1, 'BUY']]) }));
    expect(idea.score).toBe(6); // 2 + 1 + 2 + 1 + 1 - 1
    expect(idea.cautions).toEqual(['Directors sold Rs 5.0 mn net in the last 90 days']);
    expect(idea.reasons).toContain('Past cases on the CSE: typical +2.0% vs the ASPI');
    expect(ideaLine(idea)).toContain('Watch: Directors sold');
  });

  it('answers /ideas and /evidence', () => {
    expect(COMMANDS.some((command) => command.name === 'ideas')).toBe(true);
    expect(COMMANDS.some((command) => command.name === 'evidence')).toBe(true);
    expect(formatIdeas([])).toContain('No stock has enough good signs');
    expect(formatEvidence([])).toContain('No evidence yet');
  });
});

describe('event studies', () => {
  // 70 trading days for one stock rising 1% a day after day 1; flat ASPI.
  const dates = Array.from({ length: 70 }, (_, index) => `2026-${String(Math.floor(index / 28) + 1).padStart(2, '0')}-${String((index % 28) + 1).padStart(2, '0')}`);
  const closes = new Map<number, [string, number][]>([[1, dates.map((date, index) => [date, 100 * Math.pow(1.01, index)] as [string, number])]]);
  const aspi: [string, number][] = dates.map((date) => [date, 1000]);

  it('enters the day after the event and measures vs the ASPI', () => {
    const [month] = runStudies([{ stockId: 1, date: dates[0], kind: 'director_buy' }], closes, aspi);
    expect(month.horizonDays).toBe(21);
    expect(month.cases).toBe(1);
    expect(month.avgExcessPct).toBeCloseTo((Math.pow(1.01, 21) - 1) * 100, 6);
    expect(month.beatMarketPct).toBe(100);
  });

  it('counts one case per stock, kind and month, and skips events without enough days after', () => {
    const events = [
      { stockId: 1, date: dates[0], kind: 'director_buy' as const },
      { stockId: 1, date: dates[1], kind: 'director_buy' as const }, // same month: same purchase
      { stockId: 1, date: dates[60], kind: 'breakout' as const }, // no 21 days after
    ];
    const rows = runStudies(events, closes, aspi);
    expect(rows.find((study) => study.kind === 'director_buy' && study.horizonDays === 21)!.cases).toBe(1);
    expect(rows.find((study) => study.kind === 'breakout' && study.horizonDays === 21)!.cases).toBe(0);
  });

  it('only speaks with enough cases', () => {
    const base: StudyRow = { kind: 'director_buy', horizonDays: 63, cases: 41, avgExcessPct: 3.5, medianExcessPct: 3.1, beatMarketPct: 62, avgReturnPct: 5 };
    expect(evidenceSentence(base)).toBe('On the CSE after directors bought: typical +3.1% vs the ASPI over 3 months, beat it in 62% of 41 cases');
    expect(studyVerdict(base)).toBe('Has tended to beat the market');
    expect(evidenceSentence({ ...base, cases: 3 })).toBeNull();
    expect(studyVerdict({ ...base, medianExcessPct: 0.2 })).toBe('No clear edge');
  });
});
