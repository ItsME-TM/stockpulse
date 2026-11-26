// Loads your investing rules and checks them against holdings, prices and company numbers.
import { SupabaseClient } from '@supabase/supabase-js';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { loadRiskInputs, loadScreenerRows } from '@/lib/risk/load';
import { analysePortfolio, PortfolioRisk } from '@/lib/risk/portfolio';
import { checkRules, RuleCheck, RuleKind, RuleRow, StockNumbers } from './rules';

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
  return { checks: checkRules(rules, risk, prices, numbers), risk, rows };
}
