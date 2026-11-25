// How much to buy, and how to get back to the weights you chose. Pure.
import { TYPICAL_FEE_RATE } from './pretrade';
import { MAX_STOCK_WEIGHT_PCT, PortfolioRisk } from './portfolio';

// ---- Position sizing: "if I am wrong, how much do I lose?" ----

export const DEFAULT_RISK_PCT = 1; // lose at most 1% of the portfolio if the stop is hit: a common rule
export const MAX_RISK_PCT = 5;

export interface SizingInput {
  portfolioValue: number;
  existingValue: number; // what you already hold of this stock
  entryPrice: number;
  stopPrice: number;
  riskPct: number;
  maxWeightPct: number; // your "no stock above X%" rule, or the usual 20%
}

export interface PositionSize {
  riskBudgetRs: number;
  lossPerShare: number; // buy at the entry, sell at the stop, both fees included
  sharesByRisk: number;
  sharesByWeight: number;
  suggestedShares: number;
  limitedBy: 'risk' | 'weight';
  cost: number; // suggested shares x entry, with the buying fee
  lossIfStopped: number;
}

export type SizingResult = { ok: true; size: PositionSize } | { ok: false; reason: string };

export function positionSize(input: SizingInput): SizingResult {
  if (input.portfolioValue <= 0) return { ok: false, reason: 'Add your holdings first: the size is a share of your portfolio.' };
  if (!(input.stopPrice > 0) || input.stopPrice >= input.entryPrice) return { ok: false, reason: 'The stop must be below the price you pay.' };
  const riskPct = Math.min(Math.max(input.riskPct, 0.1), MAX_RISK_PCT);

  const riskBudgetRs = (input.portfolioValue * riskPct) / 100;
  const lossPerShare = input.entryPrice * (1 + TYPICAL_FEE_RATE) - input.stopPrice * (1 - TYPICAL_FEE_RATE);
  const sharesByRisk = Math.floor(riskBudgetRs / lossPerShare);

  // (existing + shares x price) / (portfolio + shares x price) <= max weight, solved for shares.
  const weight = input.maxWeightPct / 100;
  const roomRs = weight * input.portfolioValue - input.existingValue;
  const sharesByWeight = Math.max(0, Math.floor(roomRs / (input.entryPrice * (1 - weight))));

  const suggestedShares = Math.min(sharesByRisk, sharesByWeight);
  return {
    ok: true,
    size: {
      riskBudgetRs,
      lossPerShare,
      sharesByRisk,
      sharesByWeight,
      suggestedShares,
      limitedBy: sharesByWeight < sharesByRisk ? 'weight' : 'risk',
      cost: suggestedShares * input.entryPrice * (1 + TYPICAL_FEE_RATE),
      lossIfStopped: suggestedShares * lossPerShare,
    },
  };
}

// The max weight to size against: your own "no stock above X%" rule if you set one.
export function maxWeightFromRules(rules: { kind: string; threshold: number }[]): number {
  const own = rules.filter((rule) => rule.kind === 'max_stock_pct').map((rule) => rule.threshold);
  return own.length > 0 ? Math.min(...own) : MAX_STOCK_WEIGHT_PCT;
}

// ---- Rebalancing to target weights ----

export const MIN_REBALANCE_TRADE_RS = 25_000; // smaller trades cost more in fees than the drift is worth
export const MIN_DRIFT_POINTS = 1; // within 1 percentage point of the target is close enough

export type RebalanceAction = 'buy' | 'sell' | 'hold';

export interface RebalanceLine {
  stockId: number;
  symbol: string;
  weightPct: number;
  targetPct: number | null;
  action: RebalanceAction;
  shares: number;
  amountRs: number; // trade value, before fees
}

export interface RebalancePlan {
  lines: RebalanceLine[];
  targetsTotalPct: number;
  untargetedPct: number; // holdings without a target keep their value
  sellsRs: number;
  buysRs: number;
  feesRs: number;
  newMoneyRs: number; // > 0: you need to add this; < 0: the plan frees this much cash
}

export function rebalance(risk: PortfolioRisk, targets: Map<number, number>): RebalancePlan {
  const lines: RebalanceLine[] = [];
  let targetsTotalPct = 0;
  let untargetedPct = 0;
  let sellsRs = 0;
  let buysRs = 0;
  for (const position of risk.positions) {
    const targetPct = targets.get(position.stockId) ?? null;
    const base = { stockId: position.stockId, symbol: position.symbol, weightPct: position.weightPct, targetPct };
    if (targetPct === null) {
      untargetedPct += position.weightPct;
      lines.push({ ...base, action: 'hold', shares: 0, amountRs: 0 });
      continue;
    }
    targetsTotalPct += targetPct;
    const price = position.price ?? position.avgCost;
    const gapRs = (targetPct / 100) * risk.totalValue - position.value;
    const shares = price > 0 ? Math.floor(Math.abs(gapRs) / price) : 0;
    const amountRs = shares * price;
    const closeEnough = Math.abs(targetPct - position.weightPct) < MIN_DRIFT_POINTS || amountRs < MIN_REBALANCE_TRADE_RS;
    if (closeEnough) {
      lines.push({ ...base, action: 'hold', shares: 0, amountRs: 0 });
      continue;
    }
    const action: RebalanceAction = gapRs > 0 ? 'buy' : 'sell';
    if (action === 'buy') buysRs += amountRs;
    if (action === 'sell') sellsRs += amountRs;
    lines.push({ ...base, action, shares, amountRs });
  }
  const feesRs = (buysRs + sellsRs) * TYPICAL_FEE_RATE;
  return { lines, targetsTotalPct, untargetedPct, sellsRs, buysRs, feesRs, newMoneyRs: buysRs - sellsRs + feesRs };
}
