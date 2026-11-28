// Loads your investing rules and checks them against holdings, prices and company numbers.
import { SupabaseClient } from '@supabase/supabase-js';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { loadRiskInputs, loadScreenerRows } from '@/lib/risk/load';
import { analysePortfolio, PortfolioRisk } from '@/lib/risk/portfolio';
import { checkRules, RuleCheck, RuleKind, RuleMarketData, RuleRow, StockNumbers, TECHNICAL_RULE_KINDS } from './rules';
import { loadHoldingPeaks, loadTechnicals } from './technical-load';

export interface RulesData {
  checks: RuleCheck[];
  risk: PortfolioRisk;
  rows: ScreenerRow[];
}

// One user's rules, checked against today's portfolio and prices.
// Website: the user's own client (RLS). Telegram bot and digest: the service client with userId.
export async function loadRules(client: SupabaseClient, userId?: string): Promise<RuleRow[]> {
  let query = client.from('user_rules').select('id, kind, threshold, stock_id, note, stocks(symbol)').order('id');
  if (userId) query = query.eq('user_id', userId);
  const { data } = await query;
  return (data ?? []).map((row: any) => {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    return { id: row.id, kind: row.kind as RuleKind, threshold: Number(row.threshold), stockId: row.stock_id, symbol: stock?.symbol ?? null, note: row.note };
  });
}

export async function loadRuleChecks(client: SupabaseClient, userId?: string, preloadedRows?: ScreenerRow[]): Promise<RulesData> {
  const rows = preloadedRows ?? (await loadScreenerRows());
  const [rules, inputs] = await Promise.all([loadRules(client, userId), loadRiskInputs(client, userId, rows)]);
  const risk = analysePortfolio(inputs);
  const prices = new Map<number, number>();
  const numbers = new Map<number, StockNumbers>();
  for (const row of rows) {
    if (row.price !== null) prices.set(row.id, row.price);
    numbers.set(row.id, { pe: row.pe, pbv: row.pbv, dividendYieldPct: row.dividendYieldPct });
  }
  const market = await loadRuleMarketData(client, rules, risk, userId);
  return { checks: checkRules(rules, risk, prices, numbers, market), risk, rows };
}

// RSI / moving averages for the stocks in trader rules, and holding peaks for a trailing stop. Nothing is read
// when you have neither kind of rule.
async function loadRuleMarketData(client: SupabaseClient, rules: RuleRow[], risk: PortfolioRisk, userId?: string): Promise<RuleMarketData> {
  const technicalStockIds = rules
    .filter((rule) => TECHNICAL_RULE_KINDS.includes(rule.kind) && rule.stockId !== null)
    .map((rule) => rule.stockId as number);
  const hasTrailingStop = rules.some((rule) => rule.kind === 'trailing_stop_pct');
  const heldIds = risk.positions.map((position) => position.stockId);
  const [technicals, peaks] = await Promise.all([
    technicalStockIds.length > 0 ? loadTechnicals(technicalStockIds) : Promise.resolve(undefined),
    hasTrailingStop ? loadHoldingPeaks(client, heldIds, userId) : Promise.resolve(undefined),
  ]);
  return { technicals, peaks };
}
