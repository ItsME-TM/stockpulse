// Tests: the dividend income plan and the XD-day price drop.
import { describe, expect, it } from 'vitest';
import { incomePlan, mergeDividends, payDay, xdDrop, xdSentence } from '@/lib/events/income';
import { CorporateEventRow } from '@/lib/events/calendar';
import { formatIncome } from '@/lib/telegram/format';

const TODAY = '2026-11-25';

function event(overrides: Partial<CorporateEventRow>): CorporateEventRow {
  return {
    announcementId: 1, stockId: 1, symbol: 'MELS.N0000', kind: 'dividend', announcedOn: '2026-11-10', xdDate: null, paymentDate: null,
    eventDate: null, amountPerShare: 2.75, remarks: null, url: null, ...overrides,
  };
}

describe('dividend income plan', () => {
  it('merges the first notice and the (DATES) notice of one dividend', () => {
    const merged = mergeDividends([
      event({ announcementId: 1 }),
      event({ announcementId: 2, announcedOn: '2026-11-18', xdDate: '2026-12-02', paymentDate: '2026-12-18' }),
      event({ announcementId: 3, announcedOn: '2026-05-10', amountPerShare: 2.75 }), // same amount, months apart: another dividend
      event({ announcementId: 4, kind: 'agm', amountPerShare: null }),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.find((dividend) => dividend.announcedOn === '2026-11-10')).toMatchObject({ xdDate: '2026-12-02', paymentDate: '2026-12-18' });
    expect(payDay({ stockId: 1, symbol: 'X', amountPerShare: 1, announcedOn: '2026-01-01', xdDate: '2026-01-10', paymentDate: null })).toBe('2026-01-24');
  });

  it('counts declared dividends and repeats last year, without counting one twice', () => {
    const dividends = mergeDividends([
      event({ announcementId: 1, announcedOn: '2026-11-18', xdDate: '2026-12-02', paymentDate: '2026-12-18' }), // declared
      event({ announcementId: 2, announcedOn: '2025-12-01', paymentDate: '2025-12-20', amountPerShare: 2.5 }), // covered by the declared one
      event({ announcementId: 3, announcedOn: '2026-05-05', paymentDate: '2026-06-10', amountPerShare: 1.5 }), // repeats June 2027
      event({ announcementId: 4, announcedOn: '2024-05-05', paymentDate: '2024-06-10', amountPerShare: 1.2 }),
    ]);
    const plan = incomePlan(dividends, [{ stockId: 1, symbol: 'MELS.N0000', quantity: 1000, avgCost: 50, price: 80 }], new Map(), TODAY);
    expect(plan.months.find((month) => month.month === '2026-12')).toMatchObject({ announcedRs: 2750, expectedRs: 0 });
    expect(plan.months.find((month) => month.month === '2027-06')).toMatchObject({ announcedRs: 0, expectedRs: 1500 });
    expect(plan.nextYearRs).toBe(4250);
    expect(plan.nextYearAfterTaxRs).toBeCloseTo(4250 * 0.85, 9);
    const [stock] = plan.stocks;
    expect(stock.lastYearPerShare).toBe(4); // 2.50 (Dec 2025) + 1.50 (Jun 2026)
    expect(stock.yieldOnCostPct).toBeCloseTo(8, 9);
    expect(stock.currentYieldPct).toBeCloseTo(5, 9);
    expect(stock.steadiness).toBe('every year'); // 2024, 2025 and 2026
  });

  it('measures how far prices fall on XD day', () => {
    const dividends = Array.from({ length: 5 }, (_, index) => ({ stockId: 1, symbol: 'X', amountPerShare: 2, announcedOn: null, xdDate: `2026-0${index + 1}-10`, paymentDate: null }));
    const closes = new Map<number, [string, number][]>([[1, dividends.flatMap((dividend) => [[`2026-0${dividend.xdDate!.slice(6, 7)}-09`, 100], [dividend.xdDate!, 98.2]] as [string, number][])]]);
    const drop = xdDrop(dividends, closes, TODAY);
    expect(drop.cases).toBe(5);
    expect(drop.averageDropShare).toBeCloseTo(0.9, 9);
    expect(xdSentence(drop)).toContain('about 90% of the dividend');
    expect(xdSentence({ cases: 2, averageDropShare: 0.9 })).toBeNull();
  });

  it('answers /income', () => {
    const plan = incomePlan([], [{ stockId: 1, symbol: 'MELS.N0000', quantity: 1, avgCost: 1, price: 1 }], new Map(), TODAY);
    expect(formatIncome(plan)).toContain('nothing declared or expected yet');
  });
});
