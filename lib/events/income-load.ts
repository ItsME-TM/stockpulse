// Loads what the dividend income plan needs: holdings, past and announced dividends.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { loadCloses } from '@/lib/performance/load';
import { loadEventRows } from './load';
import { IncomeHolding, incomePlan, IncomePlan, mergeDividends } from './income';

const HISTORY_DAYS = 1100; // three years: how steadily each company pays, and enough XD days to judge

// The dividend income plan for one user's holdings (website: the user's client; bot: the service client with userId).
export async function loadIncomePlan(client: SupabaseClient, userId?: string): Promise<IncomePlan> {
  let holdingsQuery = client.from('holdings').select('stock_id, quantity, avg_cost, stocks(symbol)');
  if (userId) holdingsQuery = holdingsQuery.eq('user_id', userId);
  const { data } = await holdingsQuery;
  const stockIds = (data ?? []).map((row) => row.stock_id as number);
  const [events, closes] = await Promise.all([loadEventRows(client, stockIds, 'dividend'), loadCloses(client, stockIds, addDays(todaySLT(), -HISTORY_DAYS))]);
  const holdings: IncomeHolding[] = (data ?? []).map((row: any) => ({
    stockId: row.stock_id,
    symbol: (Array.isArray(row.stocks) ? row.stocks[0] : row.stocks)?.symbol ?? '?',
    quantity: Number(row.quantity),
    avgCost: Number(row.avg_cost),
    price: closes.get(row.stock_id)?.at(-1)?.[1] ?? null,
  }));
  return incomePlan(mergeDividends(events), holdings, closes, todaySLT());
}
