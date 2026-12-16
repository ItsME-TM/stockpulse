// Tests: position sizing and rebalancing.
import { describe, expect, it } from 'vitest';
import { maxWeightFromRules, positionSize, rebalance } from '@/lib/risk/sizing';
import { analysePortfolio, RiskPositionInput } from '@/lib/risk/portfolio';
import { formatSizing } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';
import { toPlainText } from '@/lib/telegram/layout';

function holding(stockId: number, symbol: string, quantity: number, price: number): RiskPositionInput {
  return { stockId, symbol, name: symbol, sector: 'Banks', quantity, avgCost: price, price, beta: 1, avgDailyVolume: 100_000 };
}

describe('position sizing', () => {
  const base = { portfolioValue: 1_000_000, existingValue: 0, entryPrice: 20, stopPrice: 17, riskPct: 1, maxWeightPct: 20 };

  it('sizes so a fall to the stop loses about 1% of the portfolio, fees included', () => {
    const result = positionSize(base);
    if (!result.ok) throw new Error(result.reason);
    // loss per share = 20 x 1.0112 - 17 x 0.9888 = 3.414
    expect(result.size.lossPerShare).toBeCloseTo(3.414, 3);
    expect(result.size.sharesByRisk).toBe(2928); // 10,000 / 3.4144
    expect(result.size.limitedBy).toBe('risk');
    expect(result.size.lossIfStopped).toBeLessThanOrEqual(10_000);
  });

  it('is capped by the stock weight limit when the stop is tight', () => {
    const result = positionSize({ ...base, stopPrice: 19.8 }); // only Rs 0.65 at risk per share
    if (!result.ok) throw new Error(result.reason);
    // weight cap: (0.2 x 1,000,000) / (20 x 0.8) = 12,500 shares
    expect(result.size.sharesByWeight).toBe(12500);
    expect(result.size.suggestedShares).toBe(12500);
    expect(result.size.limitedBy).toBe('weight');
  });

  it('leaves no room when you already hold the maximum', () => {
    const result = positionSize({ ...base, existingValue: 250_000 });
    if (!result.ok) throw new Error(result.reason);
    expect(result.size.suggestedShares).toBe(0);
  });

  it('explains bad inputs', () => {
    expect(positionSize({ ...base, stopPrice: 21 })).toEqual({ ok: false, reason: 'The stop must be below the price you pay.' });
    expect(positionSize({ ...base, portfolioValue: 0 }).ok).toBe(false);
  });

  it('uses your own stock limit rule', () => {
    expect(maxWeightFromRules([])).toBe(20);
    expect(maxWeightFromRules([{ kind: 'max_stock_pct', threshold: 15 }, { kind: 'max_beta', threshold: 1.2 }])).toBe(15);
  });

  it('answers /size', () => {
    expect(COMMANDS.some((command) => command.name === 'size')).toBe(true);
    const text = toPlainText(formatSizing('JKH.N0000', 20, 17, 1, positionSize(base)));
    expect(text).toContain('Buy at most 2,928 shares');
    expect(text).toContain('/check JKH 2928');
  });
});

describe('rebalancing', () => {
  // JKH 50%, COMB 30%, HAYL 20% of Rs 1,000,000
  const risk = analysePortfolio([holding(1, 'JKH', 25_000, 20), holding(2, 'COMB', 3_000, 100), holding(3, 'HAYL', 2_000, 100)]);

  it('trims the winner and tops up the laggard', () => {
    const plan = rebalance(risk, new Map([[1, 35], [2, 35]]));
    const jkh = plan.lines.find((line) => line.symbol === 'JKH')!;
    const comb = plan.lines.find((line) => line.symbol === 'COMB')!;
    const hayl = plan.lines.find((line) => line.symbol === 'HAYL')!;
    expect(jkh).toMatchObject({ action: 'sell', shares: 7500, amountRs: 150_000 });
    expect(comb).toMatchObject({ action: 'buy', shares: 500, amountRs: 50_000 });
    expect(hayl).toMatchObject({ action: 'hold', targetPct: null });
    expect(plan.targetsTotalPct).toBe(70);
    expect(plan.untargetedPct).toBe(20);
    expect(plan.newMoneyRs).toBeLessThan(0); // sells more than it buys: frees cash
    expect(plan.feesRs).toBeCloseTo(200_000 * 0.0112, 5);
  });

  it('skips small drifts', () => {
    const plan = rebalance(risk, new Map([[2, 30.5], [3, 22]]));
    expect(plan.lines.find((line) => line.symbol === 'COMB')!.action).toBe('hold'); // half a point
    expect(plan.lines.find((line) => line.symbol === 'HAYL')!.action).toBe('hold'); // Rs 20,000 < Rs 25,000
    expect(plan.buysRs + plan.sellsRs).toBe(0);
  });
});
