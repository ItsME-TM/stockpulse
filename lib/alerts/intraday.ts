// Checks during trading hours on live CSE prices: your price alerts, the stop and target prices you wrote in the
// decision journal, trailing stops, and big moves in stocks you hold. Pure. Each alert has a key so it is sent at most once a day.
import { formatNumber } from '@/lib/db/queries';
import { PRICE_RULE_KINDS, priceRuleBreaches, RuleRow, trailingStopBreach } from '@/lib/rules/rules';
import { HoldingPeak } from '@/lib/rules/technical';

// CSE trading session (SLT): 09:30-14:30. A few minutes after the close still sees the final prices.
export const SESSION_START_MINUTES = 9 * 60 + 30;
export const SESSION_END_MINUTES = 14 * 60 + 40;
export const BIG_MOVE_PCT = 5;

export interface LivePrice {
  price: number;
  changePct: number | null;
}

export interface PlannedPrices {
  stockId: number;
  symbol: string;
  stopPrice: number | null; // "the price that would prove me wrong"
  targetPrice: number | null;
}

export interface HeldStock {
  stockId: number;
  symbol: string;
  avgCost: number;
}

export interface IntradayAlert {
  key: string;
  message: string;
}

export interface IntradayInput {
  rules: RuleRow[];
  planned: PlannedPrices[];
  held: HeldStock[];
  live: Map<number, LivePrice>;
  peaks?: Map<number, HoldingPeak>; // highest close since you bought, for trailing stops
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

export function isTradingTime(minutesOfDay: number): boolean {
  return minutesOfDay >= SESSION_START_MINUTES && minutesOfDay <= SESSION_END_MINUTES;
}

function priceRuleAlerts(rules: RuleRow[], live: Map<number, LivePrice>): IntradayAlert[] {
  const prices = new Map<number, number>();
  for (const [stockId, quote] of live) prices.set(stockId, quote.price);
  return rules
    .filter((rule) => PRICE_RULE_KINDS.includes(rule.kind))
    .flatMap((rule) => priceRuleBreaches(rule, prices).map((breach) => ({ key: `rule:${rule.id}`, message: breach.message })));
}

function plannedPriceAlerts(planned: PlannedPrices[], live: Map<number, LivePrice>): IntradayAlert[] {
  const alerts: IntradayAlert[] = [];
  for (const plan of planned) {
    const quote = live.get(plan.stockId);
    if (!quote) continue;
    const name = shortSymbol(plan.symbol);
    const now = `Rs ${formatNumber(quote.price)}`;
    if (plan.stopPrice !== null && quote.price <= plan.stopPrice) {
      alerts.push({
        key: `stop:${plan.stockId}:${plan.stopPrice}`,
        message: `${name} is at ${now}, at or below your stop of Rs ${formatNumber(plan.stopPrice)}: the price you said would prove you wrong.`,
      });
    }
    if (plan.targetPrice !== null && quote.price >= plan.targetPrice) {
      alerts.push({
        key: `target:${plan.stockId}:${plan.targetPrice}`,
        message: `${name} is at ${now}, at or above your target of Rs ${formatNumber(plan.targetPrice)}. Take profit, or raise your stop?`,
      });
    }
  }
  return alerts;
}

function bigMoveAlerts(held: HeldStock[], live: Map<number, LivePrice>): IntradayAlert[] {
  const alerts: IntradayAlert[] = [];
  for (const stock of held) {
    const quote = live.get(stock.stockId);
    if (!quote || quote.changePct === null || Math.abs(quote.changePct) < BIG_MOVE_PCT) continue;
    const direction = quote.changePct > 0 ? 'up' : 'down';
    const vsCost = stock.avgCost > 0 ? ` (${formatNumber(((quote.price - stock.avgCost) / stock.avgCost) * 100, 1)}% vs what you paid)` : '';
    alerts.push({
      key: `move:${stock.stockId}:${direction}`,
      message: `${shortSymbol(stock.symbol)} is ${direction} ${formatNumber(Math.abs(quote.changePct), 1)}% today at Rs ${formatNumber(quote.price)}${vsCost}. Check the news before you react.`,
    });
  }
  return alerts;
}

// A trailing stop on the live price: the closing peak is from earlier days, today's price is live.
function trailingStopAlerts(rules: RuleRow[], held: HeldStock[], live: Map<number, LivePrice>, peaks: Map<number, HoldingPeak>): IntradayAlert[] {
  const alerts: IntradayAlert[] = [];
  for (const rule of rules.filter((item) => item.kind === 'trailing_stop_pct')) {
    for (const stock of held) {
      const quote = live.get(stock.stockId);
      const peak = peaks.get(stock.stockId);
      if (!quote || !peak) continue;
      const found = trailingStopBreach(stock.symbol, quote.price, peak, rule.threshold);
      if (found) alerts.push({ key: `trail:${rule.id}:${stock.stockId}`, message: found.message });
    }
  }
  return alerts;
}

export function findIntradayAlerts(input: IntradayInput): IntradayAlert[] {
  return [
    ...priceRuleAlerts(input.rules, input.live),
    ...plannedPriceAlerts(input.planned, input.live),
    ...trailingStopAlerts(input.rules, input.held, input.live, input.peaks ?? new Map()),
    ...bigMoveAlerts(input.held, input.live),
  ];
}

// The newest buy with a stop or target per stock you still hold: that is the plan that applies now.
export function currentPlans(
  buys: { stockId: number; symbol: string; tradeDate: string; stopPrice: number | null; targetPrice: number | null }[],
  heldIds: Set<number>,
): PlannedPrices[] {
  const newest = new Map<number, (typeof buys)[number]>();
  for (const buy of buys) {
    if (!heldIds.has(buy.stockId)) continue;
    if (buy.stopPrice === null && buy.targetPrice === null) continue;
    const seen = newest.get(buy.stockId);
    if (!seen || buy.tradeDate > seen.tradeDate) newest.set(buy.stockId, buy);
  }
  return Array.from(newest.values()).map((buy) => ({ stockId: buy.stockId, symbol: buy.symbol, stopPrice: buy.stopPrice, targetPrice: buy.targetPrice }));
}

export function alertMessage(alerts: IntradayAlert[]): string {
  return ['⏰ During trading', ...alerts.map((alert) => `• ${alert.message}`), 'Acted on it? Record it here: /sell SYMBOL SHARES PRICE (or /buy). Live CSE prices. Not financial advice.'].join('\n');
}
