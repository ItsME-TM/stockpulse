// Tests for share actions: ratios, adjusted prices, holdings after a split, the rights calculator and split detection.
import { describe, expect, it } from 'vitest';
import { actionSentence, adjustCloses, applyActionToHolding, possibleSplits, priceFactor, rightsCalculator, ShareAction, shareMultiplier } from '@/lib/actions/actions';
import { realizedSummary } from '@/lib/performance/realized';
import { computePerformance } from '@/lib/performance/returns';
import { applyShareChange } from '@/lib/performance/holdings';

function action(kind: ShareAction['kind'], newShares: number, perHeld: number, exDate = '2026-06-01', issuePrice: number | null = null): ShareAction {
  return { stockId: 1, kind, exDate, newShares, perHeld, issuePrice };
}

describe('shareMultiplier', () => {
  it('reads each kind of ratio', () => {
    expect(shareMultiplier(action('split', 5, 1))).toBe(5);
    expect(shareMultiplier(action('consolidation', 1, 10))).toBe(0.1);
    expect(shareMultiplier(action('bonus', 1, 10))).toBeCloseTo(1.1);
    expect(shareMultiplier(action('scrip', 1, 20))).toBeCloseTo(1.05);
    expect(shareMultiplier(action('rights', 1, 4, '2026-06-01', 10))).toBe(1);
  });
});

describe('adjustCloses', () => {
  it('divides prices before a 5-for-1 split by 5', () => {
    const series: [string, number][] = [['2026-05-29', 100], ['2026-06-01', 20.5], ['2026-06-02', 21]];
    expect(adjustCloses(series, [action('split', 5, 1)])).toEqual([['2026-05-29', 20], ['2026-06-01', 20.5], ['2026-06-02', 21]]);
  });

  it('stacks two actions', () => {
    const series: [string, number][] = [['2026-01-02', 100], ['2026-03-02', 50], ['2026-06-02', 10]];
    const adjusted = adjustCloses(series, [action('split', 2, 1, '2026-03-01'), action('split', 5, 1, '2026-06-01')]);
    expect(adjusted.map(([, close]) => close)).toEqual([10, 10, 10]);
  });

  it('adjusts for a rights issue by the theoretical ex-rights price', () => {
    // 1 for 4 at Rs 50 with the price at Rs 100: TERP = (4 x 100 + 50) / 5 = 90
    expect(priceFactor(action('rights', 1, 4, '2026-06-01', 50), 100)).toBeCloseTo(0.9);
    expect(priceFactor(action('rights', 1, 4, '2026-06-01', 120), 100)).toBe(1);
  });

  it('ignores an action whose ex-date has not come yet', () => {
    const series: [string, number][] = [['2026-05-28', 100], ['2026-05-29', 101]];
    expect(adjustCloses(series, [action('rights', 1, 4, '2026-12-01', 50)])).toEqual(series);
  });

  it('leaves the series alone when nothing happened in it', () => {
    const series: [string, number][] = [['2026-07-01', 10]];
    expect(adjustCloses(series, [action('split', 5, 1)])).toEqual(series);
  });
});

describe('applyActionToHolding', () => {
  it('keeps the money invested the same', () => {
    expect(applyActionToHolding(1000, 50, action('split', 5, 1))).toEqual({ quantity: 5000, avgCost: 10, sharesAdded: 4000 });
  });

  it('drops fractions of a share in a bonus issue', () => {
    const after = applyActionToHolding(105, 20, action('bonus', 1, 10));
    expect(after.quantity).toBe(115);
    expect(after.avgCost).toBeCloseTo((105 * 20) / 115);
  });

  it('shrinks the count in a consolidation', () => {
    expect(applyActionToHolding(1000, 2, action('consolidation', 1, 10))).toEqual({ quantity: 100, avgCost: 20, sharesAdded: -900 });
  });
});

describe('rightsCalculator', () => {
  const result = rightsCalculator({ sharesHeld: 1000, price: 100, newShares: 1, perHeld: 4, issuePrice: 50 });

  it('works out the entitlement and prices', () => {
    expect(result.entitledShares).toBe(250);
    expect(result.terp).toBe(90);
    expect(result.rightValue).toBe(40);
    expect(result.discountPct).toBe(50);
    expect(result.subscribeCostRs).toBe(12_500);
  });

  it('shows that taking up or selling keeps your wealth, doing nothing loses it', () => {
    const byKey = Object.fromEntries(result.choices.map((choice) => [choice.key, choice]));
    expect(byKey.subscribe.vsTodayRs).toBeCloseTo(0);
    expect(byKey.sell_rights.vsTodayRs).toBeCloseTo(0);
    expect(byKey.let_lapse.vsTodayRs).toBeCloseTo(-10_000);
    expect(byKey.let_lapse.text).toContain('Rs 10,000 lost');
  });
});

describe('possibleSplits', () => {
  const series: [string, number][] = [['2026-05-28', 101], ['2026-05-29', 100], ['2026-06-01', 20.4], ['2026-06-02', 20.1], ['2026-06-03', 18.5]];

  it('spots a 5-for-1 split, not an ordinary fall', () => {
    expect(possibleSplits(series, [])).toEqual([{ date: '2026-06-01', changePct: expect.closeTo(-79.6, 1), kind: 'split', newShares: 5, perHeld: 1 }]);
  });

  it('stays quiet when the split is already recorded', () => {
    expect(possibleSplits(series, [action('split', 5, 1, '2026-06-01')])).toEqual([]);
  });

  it('spots a consolidation', () => {
    expect(possibleSplits([['2026-05-29', 2], ['2026-06-01', 20.3]], [])[0]).toMatchObject({ kind: 'consolidation', newShares: 1, perHeld: 10 });
  });
});

describe('actionSentence', () => {
  it('describes an action', () => {
    expect(actionSentence(action('rights', 1, 4, '2026-06-01', 50))).toBe('Rights issue, 1 for 4 at Rs 50, from 2026-06-01');
  });
});

describe('split transactions in the performance maths', () => {
  it('keeps the cost the same in realised profit', () => {
    const base = { stockId: 1, symbol: 'ABC.N0000', price: null, fees: 0, amount: null, costBasis: null };
    const summary = realizedSummary([
      { ...base, id: 1, kind: 'buy', tradeDate: '2026-01-05', quantity: 100, price: 50 },
      { ...base, id: 2, kind: 'split', tradeDate: '2026-06-01', quantity: 400 }, // 5 for 1
      { ...base, id: 3, kind: 'sell', tradeDate: '2026-07-01', quantity: 500, price: 12 },
    ]);
    // cost 100 x 50 = 5,000 -> 500 shares at 10; sold at 12 -> 1,000 profit
    expect(summary.realizedRs).toBeCloseTo(1000);
  });

  it('does not count a split as a gain or a loss', () => {
    const result = computePerformance({
      transactions: [
        { stockId: 1, tradeDate: '2026-05-29', kind: 'buy', quantity: 100, price: 100, fees: 0, amount: null },
        { stockId: 1, tradeDate: '2026-06-01', kind: 'split', quantity: 400, price: null, fees: 0, amount: null },
      ],
      closes: new Map([[1, [['2026-05-29', 100], ['2026-06-01', 20]] as [string, number][]]]),
      aspi: [],
      tradingDates: ['2026-05-29', '2026-06-01'],
      tbillRatePct: null,
    });
    expect(result?.portfolioPct).toBeCloseTo(0);
  });

  it('applyShareChange moves the average cost', () => {
    expect(applyShareChange({ quantity: 100, avgCost: 50 }, 400)).toEqual({ quantity: 500, avgCost: 10 });
    expect(applyShareChange({ quantity: 100, avgCost: 50 }, -100)).toBeNull();
  });
});
