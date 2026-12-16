// Tests: returns after inflation / in USD and the market cheap-or-expensive gauge.
import { describe, expect, it } from 'vitest';
import { afterInflation, fxForPeriod, inDollars, inflationOver, realReturns } from '@/lib/performance/real';
import { marketValuation, MIN_HISTORY_DAYS, percentileOf } from '@/lib/market/valuation';
import { formatPerformance, formatValuation } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';
import { toPlainText } from '@/lib/telegram/layout';

describe('real returns', () => {
  it('takes inflation out of the return', () => {
    expect(inflationOver(10, 365)).toBeCloseTo(10, 9);
    expect(afterInflation(20, 15)).toBeCloseTo((1.2 / 1.15 - 1) * 100, 9);
  });

  it('turns a rupee return into dollars', () => {
    // +10% in rupees while the rupee went from 300 to 330 per dollar: flat in dollars
    expect(inDollars(10, 300, 330)).toBeCloseTo(0, 9);
  });

  it('picks the dollar rate on the start date, or the first one after it', () => {
    const series: [string, number][] = [['2026-01-02', 295], ['2026-01-05', 296], ['2026-11-24', 300]];
    expect(fxForPeriod(series, '2026-01-04')).toEqual({ start: 295, now: 300, startDate: '2026-01-02' });
    expect(fxForPeriod(series, '2025-12-01')).toEqual({ start: 295, now: 300, startDate: '2026-01-02' });
    expect(fxForPeriod([], '2026-01-01')).toBeNull();
  });

  it('shows both in /performance', () => {
    const real = realReturns(20, 365, 15, { start: 300, now: 315, startDate: '2026-01-02' });
    expect(real.afterInflationPct).toBeCloseTo((1.2 / 1.15 - 1) * 100, 9);
    expect(real.rupeeChangePct).toBeCloseTo(5, 9);
    const result = { startDate: '2025-11-25', points: [], invested: 100, withdrawn: 0, dividends: 0, currentValue: 120, gainRs: 20, portfolioPct: 20, aspiPct: 10, tbillPct: 9, days: 365 };
    const text = toPlainText(formatPerformance(result, real));
    expect(text).toContain('After inflation: ▲ +4.35%');
    expect(text).toContain('In US dollars: ▲ +14.29%');
    expect(text).toContain('ASPI: ▲ +10.00% (you are ahead by 10.00 points)');
  });
});

describe('market valuation gauge', () => {
  function days(count: number, peFor: (index: number) => number) {
    return Array.from({ length: count }, (_, index) => ({ date: `2026-${String(Math.floor(index / 28) + 1).padStart(2, '0')}-${String((index % 28) + 1).padStart(2, '0')}`, pe: peFor(index), pbv: 1, dividendYieldPct: 3 }));
  }

  it('places today in its own history', () => {
    expect(percentileOf(5, [4, 5, 6, 7])).toBe(37.5);
    const cheapToday = days(MIN_HISTORY_DAYS, (index) => (index === MIN_HISTORY_DAYS - 1 ? 6 : 10 + (index % 5)));
    const valuation = marketValuation(cheapToday, 8);
    expect(valuation.level).toBe('cheap');
    expect(valuation.earningsYieldPct).toBeCloseTo(100 / 6, 9);
    expect(valuation.premiumPts).toBeCloseTo(100 / 6 - 8, 9);
    expect(valuation.sentences.at(-1)).toContain('keep adding steadily');
  });

  it('waits for enough history and still compares with T-bills', () => {
    const valuation = marketValuation(days(10, () => 12.5), 9);
    expect(valuation.level).toBe('unknown');
    expect(valuation.sentences[0]).toContain(`needs ${MIN_HISTORY_DAYS} saved days (10 so far)`);
    expect(valuation.sentences[1]).toContain('8.0% a year on its price vs 9.0% for T-bills (-1.0 points): a risk-free T-bill pays more');
    expect(marketValuation([], null).sentences[0]).toContain('No market P/E saved yet');
  });

  it('answers /value', () => {
    expect(COMMANDS.some((command) => command.name === 'value')).toBe(true);
    expect(formatValuation(marketValuation([], null))).toContain('Is the market cheap?');
  });
});
