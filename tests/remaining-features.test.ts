// Tests: rules, pre-trade check, stress tests, decision journal, events calendar and foreign flow.
import { describe, expect, it } from 'vitest';
import { analysePortfolio, RiskPositionInput } from '@/lib/risk/portfolio';
import { checkRules, describeRule, RuleRow } from '@/lib/rules/rules';
import { checkPreTrade, TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';
import { getScenario, runScenario } from '@/lib/risk/scenarios';
import { buildJournal, JournalTrade } from '@/lib/performance/journal';
import { dividendsLastYear, stockIdForBase, upcomingEvents, CorporateEventRow } from '@/lib/events/calendar';
import { eventDetailFromReply, eventKindForCategory, marketDaysFromReply, parseCseDate } from '@/lib/sources/cse';
import { summariseFlows } from '@/lib/market/flows';
import { buildScreenerRow } from '@/lib/fundamentals/screener';
import { formatRules } from '@/lib/telegram/format';

function holding(overrides: Partial<RiskPositionInput>): RiskPositionInput {
  return { stockId: 1, symbol: 'AAA.N0000', name: 'A', sector: 'Banks', quantity: 100, avgCost: 100, price: 100, beta: 1, avgDailyVolume: 10_000, ...overrides };
}

function rule(overrides: Partial<RuleRow>): RuleRow {
  return { id: 1, kind: 'max_stock_pct', threshold: 20, stockId: null, symbol: null, note: null, ...overrides };
}

describe('rules', () => {
  const risk = analysePortfolio([holding({}), holding({ stockId: 2, symbol: 'BBB.N0000', sector: 'Capital Goods', price: 70 })]);
  const prices = new Map([[3, 45]]);

  it('reports each broken rule in plain words', () => {
    const checks = checkRules(
      [
        rule({}),
        rule({ id: 2, kind: 'loss_review_pct', threshold: 15 }),
        rule({ id: 3, kind: 'price_below', threshold: 50, stockId: 3, symbol: 'LGL.N0000' }),
        rule({ id: 4, kind: 'max_beta', threshold: 1.5 }),
      ],
      risk,
      prices,
    );
    expect(checks[0].breaches.map((breach) => breach.subject)).toEqual(['AAA.N0000', 'BBB.N0000']); // 59% and 41%
    expect(checks[1].breaches[0].message).toContain('BBB is 30% below what you paid');
    expect(checks[2].breaches[0].message).toContain('LGL is at Rs 45.00');
    expect(checks[3].breaches).toEqual([]);
    expect(formatRules(checks)).toContain('3 of 4 rules broken');
  });

  it('describes a rule with its number', () => {
    expect(describeRule(rule({ kind: 'max_sector_pct', threshold: 35 }))).toBe('No single sector above 35% of my portfolio');
  });
});

describe('pre-trade check', () => {
  const stock = buildScreenerRow(
    { id: 5, symbol: 'NEW.N0000', name: 'New', sector: 'Banks', board: null, stats: { last_price: 50, beta_aspi: 1.2 }, fundamentals: null, ratios: null },
    '2026-11-24',
  );

  it('works out cost, fees, break-even and the new weights', () => {
    const result = checkPreTrade({ stock, shares: 200, price: 50, avgDailyVolume: 500, holdings: [holding({})], rules: [], prices: new Map() });
    expect(result.tradeValue).toBe(10_000);
    expect(result.fees).toBeCloseTo(10_000 * TYPICAL_FEE_RATE);
    expect(result.breakEvenPct).toBeCloseTo(2.27, 1);
    expect(result.weightAfterPct).toBeCloseTo(50, 0);
    expect(result.sectorAfterPct).toBeCloseTo(100);
    expect(result.tradeVsDailyVolumePct).toBe(40);
    expect(result.worstScenario?.movePct).toBeLessThan(-20);
  });

  it('lists only rules the buy would newly break', () => {
    const rules = [rule({ id: 7, threshold: 60 })];
    const result = checkPreTrade({ stock, shares: 400, price: 50, avgDailyVolume: 10_000, holdings: [holding({ quantity: 50 })], rules, prices: new Map() });
    expect(result.newlyBrokenRules).toHaveLength(1);
    expect(result.newlyBrokenRules[0]).toContain('NEW is 80%');
  });
});

describe('stress test against cost', () => {
  it('shows where a holding would stand against what you paid', () => {
    const risk = analysePortfolio([holding({ avgCost: 50, price: 100 })]);
    const result = runScenario(getScenario('crash'), risk.positions);
    expect(result.lines[0].afterVsCostPct).toBeCloseTo(60); // 100 -> 80, still 60% above a cost of 50
    expect(result.afterVsCostPct).toBeCloseTo(60);
  });
});

describe('decision journal', () => {
  const trade: JournalTrade = { id: 1, symbol: 'AAA.N0000', stockId: 1, tradeDate: '2026-01-02', kind: 'buy', price: 100, notes: 'cheap bank', targetPrice: 130, stopPrice: 85 };
  const closes = new Map([[1, [['2026-01-02', 100], ['2026-02-02', 110], ['2026-04-03', 135], ['2026-07-06', 120]] as [string, number][]]]);
  const aspi: [string, number][] = [['2026-01-02', 1000], ['2026-02-02', 1020], ['2026-04-03', 1050], ['2026-07-06', 1100]];

  it('shows how a buy did after 1, 3 and 6 months against the ASPI and the signal that day', () => {
    const [entry] = buildJournal({ trades: [trade], closes, aspi, signals: new Map([[1, [['2025-12-31', 'BUY']]]]), today: '2026-11-24' });
    const [oneMonth, threeMonths, sixMonths] = entry.horizons.map((horizon) => horizon.stockPct ?? NaN);
    expect(oneMonth).toBeCloseTo(10);
    expect(threeMonths).toBeCloseTo(35);
    expect(sixMonths).toBeCloseTo(20);
    expect(entry.horizons[0].aspiPct).toBeCloseTo(2);
    expect(entry.signalThen).toBe('BUY');
    expect(entry.targetHit).toBe(true);
    expect(entry.stopHit).toBe(false);
    expect(entry.verdict).toContain('reached your target');
  });

  it('marks horizons that are still in the future', () => {
    const [entry] = buildJournal({ trades: [{ ...trade, tradeDate: '2026-11-01' }], closes: new Map(), aspi, signals: new Map(), today: '2026-11-24' });
    expect(entry.horizons.every((horizon) => horizon.stockPct === null)).toBe(true);
  });
});

describe('events calendar', () => {
  it('parses CSE dates, categories and a dividend announcement', () => {
    expect(parseCseDate('02 Dec 2026')).toBe('2026-12-02');
    expect(parseCseDate('nonsense')).toBeNull();
    expect(eventKindForCategory('CASH DIVIDEND')).toBe('dividend');
    expect(eventKindForCategory('SCRIP DIVIDEND (DATES)')).toBe('scrip');
    expect(eventKindForCategory('ANNUAL GENERAL MEETING - INITIAL')).toBe('agm');
    expect(eventKindForCategory('ANNUAL GENERAL MEETING - APPROVED')).toBeNull();
    const detail = eventDetailFromReply({
      reqBaseAnnouncement: { id: 40125, symbol: 'MELS', votingDivPerShare: 2.75, xd: '02 Dec 2026', payment: '18 Dec 2026', remarks: 'First Interim Dividend' },
      reqAnnouncementDocs: [{ fileUrl: 'cmt/x.pdf', baseUrl: 'https://cdn.cse.lk/' }],
    });
    expect(detail).toMatchObject({ symbolBase: 'MELS', amountPerShare: 2.75, xdDate: '2026-12-02', paymentDate: '2026-12-18', url: 'https://cdn.cse.lk/cmt/x.pdf' });
  });

  it('matches CSE short symbols to our stock list', () => {
    const stocks = [{ id: 1, symbol: 'MELS.X0000' }, { id: 2, symbol: 'MELS.N0000' }];
    expect(stockIdForBase(stocks, 'MELS')).toBe(2);
    expect(stockIdForBase(stocks, 'NOPE')).toBeNull();
  });

  const dividend: CorporateEventRow = {
    announcementId: 1, stockId: 2, symbol: 'MELS.N0000', kind: 'dividend', announcedOn: '2026-11-20',
    xdDate: '2026-12-02', paymentDate: '2026-12-18', eventDate: null, amountPerShare: 2.75, remarks: 'First Interim', url: null,
  };

  it('lists coming dates with your expected dividend', () => {
    const items = upcomingEvents([dividend], '2026-11-24', new Map([[2, 1000]]));
    expect(items.map((item) => item.date)).toEqual(['2026-12-02', '2026-12-18']);
    expect(items[0].text).toContain('about Rs 2,750');
    expect(upcomingEvents([dividend], '2026-12-20', new Map())).toEqual([]);
  });

  it('counts a dividend once even when CSE repeats it with dates', () => {
    const repeat = { ...dividend, announcementId: 2 };
    expect(dividendsLastYear([dividend, repeat], '2026-11-24', new Map([[2, 1000]]))).toBe(2750);
  });
});

describe('foreign flow', () => {
  it('reads the CSE daily market summary', () => {
    const [day] = marketDaysFromReply([[{ tradeDate: 1795372200000, equityTurnover: 1e9, equityForeignPurchase: 63_631_472, equityForeignSales: 33_693_204, per: 10.6, pbv: 1.4, dy: 3.1 }]]);
    expect(day.tradeDate).toBe('2026-11-23'); // Colombo midnight, as in the live reply
    expect(day.foreignPurchase).toBe(63_631_472);
    expect(day.marketPer).toBe(10.6);
  });

  it('calls a steady run of selling, and stays neutral when mixed or too short', () => {
    const selling = Array.from({ length: 10 }, (_, index) => ({ date: `2026-11-${String(index + 10)}`, net: index < 8 ? -200e6 : 50e6 }));
    expect(summariseFlows(selling).direction).toBe(-1);
    const mixed = selling.map((day, index) => ({ ...day, net: index % 2 === 0 ? -200e6 : 200e6 }));
    expect(summariseFlows(mixed).direction).toBe(0);
    expect(summariseFlows(selling.slice(0, 5)).direction).toBe(0);
  });
});
