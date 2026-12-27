// Tests: signals are graded on what the holder really earned, over the same days as the ASPI.
import { describe, expect, it } from 'vitest';
import { ShareAction } from '@/lib/actions/actions';
import { gradeSignal } from '@/lib/scoring/scores';
import { DatedPrices, fillForward, marketWindow, returnOver, totalReturnSeries } from '@/lib/scoring/total-return';

const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const prices = (values: number[]): DatedPrices => values.map((value, index) => [DAYS[index], value]);
const fiveDays = marketWindow(DAYS, DAYS[0], 5);

describe('dividends and splits', () => {
  it('an XD day is not a loss', () => {
    // Rs 5 dividend: the price drops from 100 to 96 on XD, so the holder is Rs 1 up.
    const closes = prices([100, 100, 96, 96, 96, 96]);
    const withDividend = totalReturnSeries(closes, [], [{ xdDate: DAYS[2], amountPerShare: 5 }]);
    expect(returnOver(closes, fiveDays)).toBe(-4);
    expect(returnOver(withDividend, fiveDays)).toBe(1);
    expect(gradeSignal('BUY', -4, 0)).toBe(false);
    expect(gradeSignal('BUY', returnOver(withDividend, fiveDays), 0)).toBe(true);
  });

  it('counts the dividend once when the stock does not trade on the XD day, and after tax when asked', () => {
    const closes: DatedPrices = [[DAYS[0], 100], [DAYS[4], 90], [DAYS[5], 90]];
    const dividend = [{ xdDate: DAYS[2], amountPerShare: 10 }];
    expect(returnOver(totalReturnSeries(closes, [], dividend), fiveDays)).toBe(0);
    expect(returnOver(totalReturnSeries(closes, [], dividend, 15), fiveDays)).toBe(-1.5);
  });

  it('ignores a dividend that went XD before or after the window', () => {
    const closes = prices([100, 100, 100, 100, 100, 100, 100]);
    for (const xdDate of [DAYS[0], DAYS[6]]) expect(returnOver(totalReturnSeries(closes, [], [{ xdDate, amountPerShare: 5 }]), fiveDays)).toBe(0);
  });

  it('undoes a split, also with a dividend after it', () => {
    const split: ShareAction = { stockId: 1, kind: 'split', exDate: DAYS[2], newShares: 5, perHeld: 1, issuePrice: null };
    const closes = prices([100, 100, 20, 20, 19, 19]);
    expect(returnOver(totalReturnSeries(closes, [split], []), fiveDays)).toBe(-5);
    expect(returnOver(totalReturnSeries(closes, [split], [{ xdDate: DAYS[4], amountPerShare: 1 }]), fiveDays)).toBe(0);
  });

  it('copes with no prices', () => {
    expect(totalReturnSeries([], [], [])).toEqual([]);
    expect(returnOver([], fiveDays)).toBeNull();
  });
});

describe('the same days as the ASPI', () => {
  it('counts market days, not the days the stock happened to trade', () => {
    // Trades on 3 of the days, then jumps after the window: the old way took that later price as "5 days later".
    const thin: DatedPrices = [[DAYS[0], 50], [DAYS[3], 51], [DAYS[6], 80]];
    expect(returnOver(thin, fiveDays)).toBe(2);
  });

  it('gives no grade when the day has not come or the stock never traded', () => {
    expect(marketWindow(DAYS, DAYS[2], 5)).toBeNull();
    expect(returnOver([[DAYS[0], 50], [DAYS[6], 80]], fiveDays)).toBeNull();
  });

  it('starts from the last price before a signal day without a trade', () => {
    expect(returnOver([['2026-11-27', 40], [DAYS[2], 44]], fiveDays)).toBe(10);
  });

  it('repeats the last price on quiet days', () => {
    expect(fillForward([[DAYS[1], 10], [DAYS[3], 12]], DAYS.slice(0, 5))).toEqual([[DAYS[1], 10], [DAYS[2], 10], [DAYS[3], 12], [DAYS[4], 12]]);
  });
});
