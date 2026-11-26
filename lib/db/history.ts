// Reads recent daily bars (close and volume) for every stock in one go (used by the activity scanner).
import { getServiceClient } from './server';

export interface DailyBar {
  trade_date: string;
  close: number;
  volume: number | null;
  turnover: number | null;
  trades: number | null;
}

// Supabase returns at most 1000 rows per request, so whole-market reads have to page.
const PAGE_SIZE = 1000;
const MAX_PAGES = 40;

// Recent daily bars for every stock in one pass (oldest first per stock). Used by the market-wide scanner,
// so it does not run one query per stock.
export async function loadRecentBarsForAllStocks(sinceDate: string): Promise<Map<number, DailyBar[]>> {
  const db = getServiceClient();
  const barsByStock = new Map<number, DailyBar[]>();

  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const { data, error } = await db
      .from('price_daily')
      .select('stock_id, trade_date, close, volume, turnover, trades')
      .gte('trade_date', sinceDate)
      .not('close', 'is', null)
      .order('stock_id', { ascending: true })
      .order('trade_date', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Loading price history failed: ${error.message}`);

    for (const row of data ?? []) {
      const bars = barsByStock.get(row.stock_id) ?? [];
      bars.push({
        trade_date: row.trade_date,
        close: Number(row.close),
        volume: row.volume === null ? null : Number(row.volume),
        turnover: row.turnover === null ? null : Number(row.turnover),
        trades: row.trades === null ? null : Number(row.trades),
      });
      barsByStock.set(row.stock_id, bars);
    }
    if (!data || data.length < PAGE_SIZE) break;
  }
  return barsByStock;
}
