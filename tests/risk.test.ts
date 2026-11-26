// Tests: portfolio risk and stress tests.
import { describe, expect, it } from 'vitest';
import { analysePortfolio, daysToSell, liquidityLevel, RiskPositionInput } from '@/lib/risk/portfolio';
import { getScenario, runScenario } from '@/lib/risk/scenarios';

function position(overrides: Partial<RiskPositionInput>): RiskPositionInput {
  return {
    stockId: 1,
    symbol: 'AAA.N0000',
    name: 'Alpha',
    sector: 'Banks',
    quantity: 1000,
    avgCost: 100,
    price: 100,
    beta: 1,
    avgDailyVolume: 100_000,
    ...overrides,
  };
}

describe('portfolio risk', () => {
  const bank = position({});
  const otherBank = position({ stockId: 2, symbol: 'BBB.N0000' });
  const exporter = position({ stockId: 3, symbol: 'CCC.N0000', sector: 'Consumer Durables & Apparel', quantity: 500, price: 40, beta: 1.5, avgDailyVolume: 100 });

  it('weights holdings and sectors by value', () => {
    const risk = analysePortfolio([bank, otherBank, exporter]);
    expect(risk.totalValue).toBe(220_000);
    expect(risk.positions[0].weightPct).toBeCloseTo(45.45, 1);
    expect(risk.sectors[0].sector).toBe('Banks');
    expect(risk.sectors[0].weightPct).toBeCloseTo(90.9, 1);
    expect(risk.effectiveStocks).toBeCloseTo(2.37, 2); // 1 / (0.4545² + 0.4545² + 0.0909²)
  });

  it('works out a value-weighted beta', () => {
    const risk = analysePortfolio([bank, exporter]);
    expect(risk.beta).toBeCloseTo((100_000 * 1 + 20_000 * 1.5) / 120_000);
  });

  it('flags concentration and hard-to-sell holdings', () => {
    const risk = analysePortfolio([bank, otherBank, exporter]);
    expect(risk.warnings.some((warning) => warning.includes('in Banks'))).toBe(true);
    expect(risk.warnings.some((warning) => warning.startsWith('AAA.N0000 is 45%'))).toBe(true);
    expect(risk.warnings.some((warning) => warning.startsWith('CCC.N0000 trades so little'))).toBe(true); // 500 / (100 x 20%) = 25 days
  });

  it('counts days to sell at a fifth of daily volume', () => {
    expect(daysToSell(1000, 1000)).toBe(5);
    expect(daysToSell(1000, null)).toBeNull();
    expect(liquidityLevel(0.5)).toBe('easy');
    expect(liquidityLevel(25)).toBe('stuck');
  });

  it('uses the cost when no price is known and handles an empty portfolio', () => {
    expect(analysePortfolio([position({ price: null, avgCost: 50 })]).totalValue).toBe(50_000);
    expect(analysePortfolio([]).positions).toEqual([]);
  });
});

describe('stress tests', () => {
  const risk = analysePortfolio([
    position({}),
    position({ stockId: 3, symbol: 'CCC.N0000', sector: 'Consumer Durables & Apparel', beta: 1.5 }),
  ]);

  it('moves every stock by the market move times its beta in a crash', () => {
    const result = runScenario(getScenario('crash'), risk.positions);
    expect(result.lines[0].symbol).toBe('CCC.N0000'); // worst first
    expect(result.lines[0].movePct).toBeCloseTo(-30);
    expect(result.totalMovePct).toBeCloseTo(-25);
  });

  it('adds sector effects from the macro factor engine', () => {
    const result = runScenario(getScenario('rupee'), risk.positions);
    const exporter = result.lines.find((line) => line.symbol === 'CCC.N0000');
    expect(exporter?.reasons[0].movePct).toBe(10); // apparel exporters: strong tailwind from a weak rupee
    expect(exporter?.movePct).toBeCloseTo(-4.5 + 10);
  });

  it('falls back to the first scenario for an unknown key', () => {
    expect(getScenario('nope').key).toBe('crash');
  });
});
