// Tests: rules on company numbers (P/E, P/BV, dividend yield).
import { describe, expect, it } from 'vitest';
import { checkRules, describeRule, RuleRow, StockNumbers } from '@/lib/rules/rules';

const risk = { positions: [], sectors: [], beta: null } as any;

function rule(kind: RuleRow['kind'], threshold: number): RuleRow {
  return { id: 1, kind, threshold, stockId: 7, symbol: 'HAYL.N0000', note: null };
}

describe('stock-number alert rules', () => {
  const numbers = new Map<number, StockNumbers>([[7, { pe: 7.4, pbv: 0.9, dividendYieldPct: 7.5 }]]);

  it('fires when the stock gets cheap or the yield gets high', () => {
    const checks = checkRules([rule('pe_below', 8), rule('pbv_below', 1), rule('yield_above', 7)], risk, new Map(), numbers);
    expect(checks.map((check) => check.breaches.length)).toEqual([1, 1, 1]);
    expect(checks[0].breaches[0].message).toBe('HAYL has a P/E of 7.4, at or below your 8.0: cheap for its profit. Time to look again?');
  });

  it('stays quiet otherwise, for loss-makers and without numbers', () => {
    expect(checkRules([rule('pe_below', 6)], risk, new Map(), numbers)[0].breaches).toEqual([]);
    const lossMaker = new Map<number, StockNumbers>([[7, { pe: -3, pbv: null, dividendYieldPct: null }]]);
    expect(checkRules([rule('pe_below', 8)], risk, new Map(), lossMaker)[0].breaches).toEqual([]);
    expect(checkRules([rule('pe_below', 8)], risk, new Map())[0].breaches).toEqual([]);
  });

  it('describes the rule with one decimal', () => {
    expect(describeRule(rule('pe_below', 8.5))).toBe("Alert me when a stock's P/E falls to 8.5 or below (HAYL.N0000)");
    expect(describeRule(rule('yield_above', 7))).toBe("Alert me when a stock's dividend yield rises to 7.0% or above (HAYL.N0000)");
  });
});
