// Personal investing rules ("never more than 20% in one stock", "review anything down 15%") and the daily check. Pure.
// Rules protect you from your own impulses; the app only reminds, it never trades.
import { formatNumber } from '@/lib/db/queries';
import { PortfolioRisk } from '@/lib/risk/portfolio';
import { crossedAverage, dropFromPeakPct, HoldingPeak, TechnicalSnapshot } from './technical';

export type RuleKind =
  | 'max_stock_pct'
  | 'max_sector_pct'
  | 'loss_review_pct'
  | 'gain_review_pct'
  | 'max_days_to_sell'
  | 'max_beta'
  | 'price_below'
  | 'price_above'
  | 'pe_below'
  | 'pbv_below'
  | 'yield_above'
  | 'trailing_stop_pct'
  | 'rsi_below'
  | 'rsi_above'
  | 'cross_below_average'
  | 'cross_above_average';

// A stock's numbers from the screener, for the "tell me when it gets cheap" rules.
export interface StockNumbers {
  pe: number | null;
  pbv: number | null;
  dividendYieldPct: number | null;
}

export interface RuleDefinition {
  kind: RuleKind;
  label: string; // shown in the "add a rule" list
  needsStock: boolean;
  suggested: number | null; // a common starting value, shown as a hint
  unit: string;
  allowedValues?: number[]; // only these numbers make sense (the moving-average lengths)
}

// Price-chart numbers and "highest since you bought" for the trader rules (left out = those rules stay quiet).
export interface RuleMarketData {
  technicals?: Map<number, TechnicalSnapshot>;
  peaks?: Map<number, HoldingPeak>;
}

export const AVERAGE_RULE_DAYS = [20, 50, 200];

export const RULE_DEFINITIONS: RuleDefinition[] = [
  { kind: 'max_stock_pct', label: 'No single stock above X% of my portfolio', needsStock: false, suggested: 20, unit: '%' },
  { kind: 'max_sector_pct', label: 'No single sector above X% of my portfolio', needsStock: false, suggested: 35, unit: '%' },
  { kind: 'loss_review_pct', label: 'Review any holding X% below what I paid', needsStock: false, suggested: 15, unit: '%' },
  { kind: 'gain_review_pct', label: 'Review taking profit on any holding X% above what I paid', needsStock: false, suggested: 50, unit: '%' },
  { kind: 'max_days_to_sell', label: 'No holding that takes more than X trading days to sell', needsStock: false, suggested: 10, unit: 'days' },
  { kind: 'max_beta', label: 'Portfolio beta (swing vs the market) not above X', needsStock: false, suggested: 1.2, unit: '' },
  { kind: 'price_below', label: 'Alert me when a stock falls to Rs X or below', needsStock: true, suggested: null, unit: 'Rs' },
  { kind: 'price_above', label: 'Alert me when a stock rises to Rs X or above', needsStock: true, suggested: null, unit: 'Rs' },
  { kind: 'pe_below', label: "Alert me when a stock's P/E falls to X or below", needsStock: true, suggested: 8, unit: '' },
  { kind: 'pbv_below', label: "Alert me when a stock's P/BV falls to X or below", needsStock: true, suggested: 1, unit: '' },
  { kind: 'yield_above', label: "Alert me when a stock's dividend yield rises to X% or above", needsStock: true, suggested: 7, unit: '%' },
  { kind: 'trailing_stop_pct', label: 'Trailing stop: warn me when a holding falls X% from its highest close since I bought', needsStock: false, suggested: 15, unit: '%' },
  { kind: 'rsi_below', label: "Alert me when a stock's RSI(14) falls to X or below (30 = oversold)", needsStock: true, suggested: 30, unit: '' },
  { kind: 'rsi_above', label: "Alert me when a stock's RSI(14) rises to X or above (70 = overbought)", needsStock: true, suggested: 70, unit: '' },
  { kind: 'cross_below_average', label: 'Alert me when a stock closes below its X-day average (20, 50 or 200)', needsStock: true, suggested: 200, unit: 'days', allowedValues: AVERAGE_RULE_DAYS },
  { kind: 'cross_above_average', label: 'Alert me when a stock closes above its X-day average (20, 50 or 200)', needsStock: true, suggested: 50, unit: 'days', allowedValues: AVERAGE_RULE_DAYS },
];

// Rules that need the price-chart numbers of their stock (loaded only when you have one of them).
export const TECHNICAL_RULE_KINDS: RuleKind[] = ['rsi_below', 'rsi_above', 'cross_below_average', 'cross_above_average'];

const ONE_DECIMAL_KINDS: RuleKind[] = ['max_beta', 'pe_below', 'pbv_below', 'yield_above'];

export interface RuleRow {
  id: number;
  kind: RuleKind;
  threshold: number;
  stockId: number | null;
  symbol: string | null;
  note: string | null;
}

export interface RuleBreach {
  subject: string; // the stock, sector or 'portfolio' that breaks the rule
  message: string;
}

export interface RuleCheck {
  rule: RuleRow;
  description: string;
  breaches: RuleBreach[]; // empty = rule is kept
}

export function getRuleDefinition(kind: string): RuleDefinition | undefined {
  return RULE_DEFINITIONS.find((definition) => definition.kind === kind);
}

export function describeRule(rule: RuleRow): string {
  const label = getRuleDefinition(rule.kind)?.label ?? rule.kind;
  const withValue = label.replace('X', formatNumber(rule.threshold, ONE_DECIMAL_KINDS.includes(rule.kind) ? 1 : 0));
  return rule.symbol ? `${withValue} (${rule.symbol})` : withValue;
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function percentVsCost(price: number | null, avgCost: number): number | null {
  if (price === null || avgCost <= 0) return null;
  return ((price - avgCost) / avgCost) * 100;
}

function breach(subject: string, message: string): RuleBreach {
  return { subject, message };
}

// The stock-number rules: P/E or P/BV at or below the limit, dividend yield at or above it.
export function numberRuleBreaches(rule: RuleRow, numbers: Map<number, StockNumbers>): RuleBreach[] {
  const stock = rule.stockId === null ? undefined : numbers.get(rule.stockId);
  if (!stock) return [];
  const name = shortSymbol(rule.symbol ?? '?');
  const limit = rule.threshold;
  if (rule.kind === 'pe_below' && stock.pe !== null && stock.pe > 0 && stock.pe <= limit) {
    return [breach(rule.symbol ?? '?', `${name} has a P/E of ${formatNumber(stock.pe, 1)}, at or below your ${formatNumber(limit, 1)}: cheap for its profit. Time to look again?`)];
  }
  if (rule.kind === 'pbv_below' && stock.pbv !== null && stock.pbv > 0 && stock.pbv <= limit) {
    return [breach(rule.symbol ?? '?', `${name} has a P/BV of ${formatNumber(stock.pbv, 2)}, at or below your ${formatNumber(limit, 1)}.`)];
  }
  if (rule.kind === 'yield_above' && stock.dividendYieldPct !== null && stock.dividendYieldPct >= limit) {
    return [breach(rule.symbol ?? '?', `${name} yields ${formatNumber(stock.dividendYieldPct, 1)}% in dividends, at or above your ${formatNumber(limit, 1)}%.`)];
  }
  return [];
}

// RSI at or past the limit; a close that crossed its moving average on the newest trading day.
export function technicalRuleBreaches(rule: RuleRow, technicals: Map<number, TechnicalSnapshot>): RuleBreach[] {
  const snapshot = rule.stockId === null ? undefined : technicals.get(rule.stockId);
  if (!snapshot) return [];
  const name = shortSymbol(rule.symbol ?? '?');
  const subject = rule.symbol ?? '?';
  const limit = rule.threshold;
  const rsi = snapshot.rsi14;
  if (rule.kind === 'rsi_below' && rsi !== null && rsi <= limit) {
    return [breach(subject, `${name}'s RSI(14) is ${formatNumber(rsi, 0)}, at or below your ${formatNumber(limit, 0)}: heavily sold lately. Oversold can stay oversold, so check why first.`)];
  }
  if (rule.kind === 'rsi_above' && rsi !== null && rsi >= limit) {
    return [breach(subject, `${name}'s RSI(14) is ${formatNumber(rsi, 0)}, at or above your ${formatNumber(limit, 0)}: it has risen fast. A good time to review your target or stop.`)];
  }
  const average = snapshot.averages[limit]?.now ?? null;
  if (rule.kind === 'cross_below_average' && average !== null && crossedAverage(snapshot, limit, 'below')) {
    return [breach(subject, `${name} closed at Rs ${formatNumber(snapshot.close)} on ${snapshot.date}, below its ${formatNumber(limit, 0)}-day average (Rs ${formatNumber(average)}).`)];
  }
  if (rule.kind === 'cross_above_average' && average !== null && crossedAverage(snapshot, limit, 'above')) {
    return [breach(subject, `${name} closed at Rs ${formatNumber(snapshot.close)} on ${snapshot.date}, above its ${formatNumber(limit, 0)}-day average (Rs ${formatNumber(average)}).`)];
  }
  return [];
}

// One holding against your trailing stop. Also used by the intraday check on live prices.
export function trailingStopBreach(symbol: string, price: number, peak: HoldingPeak, limitPct: number): RuleBreach | null {
  const drop = dropFromPeakPct(price, peak);
  if (drop < limitPct) return null;
  return breach(
    symbol,
    `${shortSymbol(symbol)} is at Rs ${formatNumber(price)}, ${formatNumber(drop, 0)}% below its highest close since you bought (Rs ${formatNumber(peak.highestClose)} on ${peak.highestOn}). Your trailing stop is ${formatNumber(limitPct, 0)}%.`,
  );
}

function trailingStopBreaches(rule: RuleRow, risk: PortfolioRisk, peaks: Map<number, HoldingPeak>): RuleBreach[] {
  const breaches: RuleBreach[] = [];
  for (const position of risk.positions) {
    const peak = peaks.get(position.stockId);
    if (!peak || position.price === null) continue;
    const found = trailingStopBreach(position.symbol, position.price, peak, rule.threshold);
    if (found) breaches.push(found);
  }
  return breaches;
}

// What breaks the rule right now, in plain sentences.
function breachesFor(rule: RuleRow, risk: PortfolioRisk, prices: Map<number, number>, numbers: Map<number, StockNumbers>, market: RuleMarketData): RuleBreach[] {
  const limit = rule.threshold;
  switch (rule.kind) {
    case 'max_stock_pct':
      return risk.positions
        .filter((position) => position.weightPct > limit)
        .map((position) => breach(position.symbol, `${shortSymbol(position.symbol)} is ${formatNumber(position.weightPct, 0)}% of your portfolio (limit ${formatNumber(limit, 0)}%).`));
    case 'max_sector_pct':
      return risk.sectors
        .filter((sector) => sector.sector !== 'Unknown' && sector.weightPct > limit)
        .map((sector) => breach(sector.sector, `${sector.sector} is ${formatNumber(sector.weightPct, 0)}% of your portfolio (limit ${formatNumber(limit, 0)}%).`));
    case 'loss_review_pct':
      return risk.positions
        .filter((position) => (percentVsCost(position.price, position.avgCost) ?? 0) <= -limit)
        .map((position) => breach(position.symbol, `${shortSymbol(position.symbol)} is ${formatNumber(Math.abs(percentVsCost(position.price, position.avgCost) ?? 0), 0)}% below what you paid. Is your reason for owning it still true?`));
    case 'gain_review_pct':
      return risk.positions
        .filter((position) => (percentVsCost(position.price, position.avgCost) ?? 0) >= limit)
        .map((position) => breach(position.symbol, `${shortSymbol(position.symbol)} is ${formatNumber(percentVsCost(position.price, position.avgCost) ?? 0, 0)}% above what you paid. Consider taking some profit or raising your stop.`));
    case 'max_days_to_sell':
      return risk.positions
        .filter((position) => position.daysToSell !== null && position.daysToSell > limit)
        .map((position) => breach(position.symbol, `${shortSymbol(position.symbol)} would take about ${Math.ceil(position.daysToSell ?? 0)} trading days to sell (limit ${formatNumber(limit, 0)}).`));
    case 'max_beta':
      if (risk.beta === null || risk.beta <= limit) return [];
      return [breach('portfolio', `Your portfolio beta is ${formatNumber(risk.beta, 2)} (limit ${formatNumber(limit, 1)}): it swings more than you wanted.`)];
    case 'price_below':
    case 'price_above':
      return priceRuleBreaches(rule, prices);
    case 'pe_below':
    case 'pbv_below':
    case 'yield_above':
      return numberRuleBreaches(rule, numbers);
    case 'trailing_stop_pct':
      return trailingStopBreaches(rule, risk, market.peaks ?? new Map());
    case 'rsi_below':
    case 'rsi_above':
    case 'cross_below_average':
    case 'cross_above_average':
      return technicalRuleBreaches(rule, market.technicals ?? new Map());
    default:
      return [];
  }
}

export const PRICE_RULE_KINDS: RuleKind[] = ['price_below', 'price_above'];

// Price alerts only need a price, so the intraday check uses this on live prices too.
export function priceRuleBreaches(rule: RuleRow, prices: Map<number, number>): RuleBreach[] {
  const price = rule.stockId === null ? undefined : prices.get(rule.stockId);
  if (price === undefined) return [];
  const name = shortSymbol(rule.symbol ?? '?');
  const limit = rule.threshold;
  if (rule.kind === 'price_below' && price <= limit) {
    return [breach(rule.symbol ?? '?', `${name} is at Rs ${formatNumber(price)}, at or below your alert of Rs ${formatNumber(limit)}.`)];
  }
  if (rule.kind === 'price_above' && price >= limit) {
    return [breach(rule.symbol ?? '?', `${name} is at Rs ${formatNumber(price)}, at or above your alert of Rs ${formatNumber(limit)}.`)];
  }
  return [];
}

// prices: latest price per stock (for price alerts on any stock, held or not).
// numbers: P/E, P/BV and yield per stock, for the stock-number rules (left out = those rules stay quiet).
// market: RSI / moving averages and holding peaks, for the trader rules (left out = those rules stay quiet).
export function checkRules(
  rules: RuleRow[],
  risk: PortfolioRisk,
  prices: Map<number, number>,
  numbers: Map<number, StockNumbers> = new Map(),
  market: RuleMarketData = {},
): RuleCheck[] {
  return rules.map((rule) => ({ rule, description: describeRule(rule), breaches: breachesFor(rule, risk, prices, numbers, market) }));
}

export function brokenRules(checks: RuleCheck[]): RuleCheck[] {
  return checks.filter((check) => check.breaches.length > 0);
}
