// "What happens if I buy this?" - checked before you place the order. Pure.
// It runs the same risk analysis, stress tests and personal rules on the portfolio as it would be after the buy.
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { checkRules, RuleRow } from '@/lib/rules/rules';
import { analysePortfolio, LiquidityLevel, liquidityLevel, daysToSell, RiskPositionInput } from './portfolio';
import { runScenario, SCENARIOS } from './scenarios';

// Brokerage + CSE + CDS + SEC fees + share transaction levy for a normal-size trade, each way.
// A typical figure, not a quote: the contract note from your broker has the exact amount.
export const TYPICAL_FEE_RATE = 0.0112;

export interface PreTradeInput {
  stock: ScreenerRow;
  shares: number;
  price: number;
  avgDailyVolume: number | null;
  holdings: RiskPositionInput[];
  rules: RuleRow[];
  prices: Map<number, number>;
}

export interface PreTradeResult {
  tradeValue: number;
  fees: number;
  totalCost: number;
  breakEvenPct: number; // how much the price must rise before selling covers both sets of fees
  weightBeforePct: number;
  weightAfterPct: number;
  sectorAfterPct: number | null;
  daysToSellAfter: number | null;
  liquidityAfter: LiquidityLevel;
  tradeVsDailyVolumePct: number | null; // the order as a share of a normal day's volume
  worstScenario: { label: string; movePct: number; lossRs: number } | null; // for this stock
  newlyBrokenRules: string[];
}

function withBuy(holdings: RiskPositionInput[], stock: ScreenerRow, shares: number, price: number, fees: number, avgDailyVolume: number | null): RiskPositionInput[] {
  const existing = holdings.find((holding) => holding.stockId === stock.id);
  if (!existing) {
    const added: RiskPositionInput = {
      stockId: stock.id,
      symbol: stock.symbol,
      name: stock.name,
      sector: stock.sector,
      quantity: shares,
      avgCost: (shares * price + fees) / shares,
      price: stock.price ?? price,
      beta: stock.betaAspi,
      avgDailyVolume,
    };
    return [...holdings, added];
  }
  const quantity = existing.quantity + shares;
  const avgCost = (existing.quantity * existing.avgCost + shares * price + fees) / quantity;
  return holdings.map((holding) => (holding.stockId === stock.id ? { ...holding, quantity, avgCost } : holding));
}

export function checkPreTrade(input: PreTradeInput): PreTradeResult {
  const tradeValue = input.shares * input.price;
  const fees = tradeValue * TYPICAL_FEE_RATE;
  const before = analysePortfolio(input.holdings);
  const after = analysePortfolio(withBuy(input.holdings, input.stock, input.shares, input.price, fees, input.avgDailyVolume));

  const positionAfter = after.positions.find((position) => position.stockId === input.stock.id);
  const positionBefore = before.positions.find((position) => position.stockId === input.stock.id);
  const sectorAfter = after.sectors.find((sector) => sector.sector === input.stock.sector);

  // Rules that are fine today but would break after this buy.
  const breachKey = (ruleId: number, subject: string) => `${ruleId}|${subject}`;
  const brokenBefore = new Set(
    checkRules(input.rules, before, input.prices).flatMap((check) => check.breaches.map((breach) => breachKey(check.rule.id, breach.subject))),
  );
  const newlyBrokenRules = checkRules(input.rules, after, input.prices)
    .flatMap((check) => check.breaches.filter((breach) => !brokenBefore.has(breachKey(check.rule.id, breach.subject))))
    .map((breach) => breach.message);

  let worstScenario: PreTradeResult['worstScenario'] = null;
  if (positionAfter) {
    for (const scenario of SCENARIOS) {
      const line = runScenario(scenario, [positionAfter]).lines[0];
      if (worstScenario === null || line.movePct < worstScenario.movePct) {
        worstScenario = { label: scenario.label, movePct: line.movePct, lossRs: (tradeValue * line.movePct) / 100 };
      }
    }
  }

  const days = positionAfter ? daysToSell(positionAfter.quantity, input.avgDailyVolume) : null;
  return {
    tradeValue,
    fees,
    totalCost: tradeValue + fees,
    breakEvenPct: ((1 + TYPICAL_FEE_RATE) / (1 - TYPICAL_FEE_RATE) - 1) * 100,
    weightBeforePct: positionBefore?.weightPct ?? 0,
    weightAfterPct: positionAfter?.weightPct ?? 0,
    sectorAfterPct: input.stock.sector && sectorAfter ? sectorAfter.weightPct : null,
    daysToSellAfter: days,
    liquidityAfter: liquidityLevel(days),
    tradeVsDailyVolumePct: input.avgDailyVolume ? (input.shares / input.avgDailyVolume) * 100 : null,
    worstScenario,
    newlyBrokenRules,
  };
}
