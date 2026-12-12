// Tests: the company-facts part of the score and the foreign-flow tilt on market mood.
import { describe, expect, it } from 'vitest';
import { FactsInput, factsScore, marketTilt } from '@/lib/scoring/facts-score';
import { withAllParts } from '@/lib/scoring/scores';
import { ScreenerRow } from '@/lib/fundamentals/screener';

function row(overrides: Partial<ScreenerRow> = {}): ScreenerRow {
  return {
    id: 1, symbol: 'ABC.N0000', name: 'ABC', sector: 'Banks', board: null, price: 100, changePct: 0, marketCap: null,
    pe: 10, pbv: 1.2, epsTtm: 10, epsBasis: null, navPerShare: null, roePct: 12, profitGrowthPct: 0, revenueGrowthPct: null,
    dividendYieldPct: null, debtToEquity: null, betaAspi: null, fromHighPct: null, turnoverYtd: null, periodEnd: null,
    stale: false, sourceUrl: null, figuresSource: null, figuresUpdated: null, onTradingView: true, ...overrides,
  };
}

function input(overrides: Partial<FactsInput> = {}): FactsInput {
  return { row: row(), sectorMedianPe: 10, quality: null, dealing: null, holderMoves: [], activity: [], ...overrides };
}

describe('company facts score', () => {
  it('is 0 with nothing notable', () => {
    expect(factsScore(input())).toEqual({ score: 0, signs: [] });
    expect(factsScore(input({ row: null, sectorMedianPe: null })).score).toBe(0);
  });

  it('adds cheap valuation, growth, director buying and a big holder raising', () => {
    const result = factsScore(
      input({
        row: row({ pe: 6, profitGrowthPct: 40 }),
        dealing: { stockId: 1, symbol: 'ABC', boughtValue: 5e6, soldValue: 0, netValue: 5e6, purchases: 2, sales: 0, lastDate: null, lean: 'buying' },
        holderMoves: [{ move: 'increased', pctBefore: 3, pctAfter: 5, holderName: 'Big Fund' }],
      }),
    );
    expect(result.signs.map((sign) => sign.key)).toEqual(['cheap', 'growth', 'director_buy', 'holder_raise']);
    expect(result.score).toBe(1); // 1 + 1.5 + 1.5 + 1 = 5 points = full scale
  });

  it('marks losses, shrinking profit and pump-and-dump risk as negative', () => {
    const result = factsScore(input({ row: row({ epsTtm: -2, pe: null, profitGrowthPct: -30 }), activity: [{ type: 'breakout', riskLevel: 'high' }] }));
    expect(result.signs.map((sign) => sign.key)).toEqual(['loss', 'shrinking', 'pump_risk']);
    expect(result.score).toBe(-0.8); // -1 - 1.5 - 1.5 = -4 points
  });

  it('ignores growth from an old report and small holder changes', () => {
    const result = factsScore(input({ row: row({ profitGrowthPct: 80, stale: true }), holderMoves: [{ move: 'increased', pctBefore: 3, pctAfter: 3.4, holderName: 'X' }] }));
    expect(result.signs).toEqual([]);
  });
});

describe('market tilt from foreign flow', () => {
  it('moves mood by steady foreign buying or selling only', () => {
    const flows = { days: 10, netRs: 2e9, buyDays: 8, sellDays: 2, direction: 1 as const };
    expect(marketTilt(0.2, flows)).toBe(0.5);
    expect(marketTilt(0.9, flows)).toBe(1);
    expect(marketTilt(0.2, { ...flows, direction: 0 })).toBe(0.2);
    expect(marketTilt(0.2, null)).toBe(0.2);
  });
});

describe('weights saved before company facts', () => {
  it('gives company facts its default share', () => {
    const weights = withAllParts({ technical: 0.45, news: 0.35, market: 0.2 });
    expect(weights.facts).toBe(0.15);
    expect(weights.technical).toBeCloseTo(0.45 * 0.85, 9);
    expect(weights.technical + weights.news + weights.market + weights.facts).toBeCloseTo(1, 9);
  });
});
