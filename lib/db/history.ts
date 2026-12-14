// Reads recent daily bars (close and volume) for every stock in one go (used by the activity scanner).
import { SupabaseClient } from '@supabase/supabase-js';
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

export interface CloseBar {
  trade_date: string;
  close: number;
  volume: number | null;
}

const IDS_PER_REQUEST = 100; // keeps the request address short
const PARALLEL_PAGES = 6;

// Daily close and volume for many stocks since a date (oldest first per stock), in as few requests as Supabase's
// 1000-row pages allow: one count, then the pages side by side. Replaces one request per stock, which was slow for
// long lists and quietly stopped at 1000 days of history.
export async function loadCloseBars(client: SupabaseClient, stockIds: number[], sinceDate: string): Promise<Map<number, CloseBar[]>> {
  const barsByStock = new Map<number, CloseBar[]>();
  const uniqueIds = Array.from(new Set(stockIds));
  const chunks: number[][] = [];
  for (let start = 0; start < uniqueIds.length; start += IDS_PER_REQUEST) chunks.push(uniqueIds.slice(start, start + IDS_PER_REQUEST));

  const pageOf = (ids: number[], page: number, withCount: boolean) =>
    client
      .from('price_daily')
      .select('stock_id, trade_date, close, volume', withCount ? { count: 'exact' } : undefined)
      .in('stock_id', ids)
      .gte('trade_date', sinceDate)
      .not('close', 'is', null)
      .order('stock_id', { ascending: true })
      .order('trade_date', { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

  const chunkRows = await Promise.all(
    chunks.map(async (ids) => {
      const first = await pageOf(ids, 0, true);
      if (first.error) throw new Error(`Loading prices failed: ${first.error.message}`);
      const rows = [...(first.data ?? [])];
      const total = first.count ?? rows.length;
      const pages = Math.min(MAX_PAGES, Math.ceil(total / PAGE_SIZE));
      for (let page = 1; page < pages; page += PARALLEL_PAGES) {
        const group = Array.from({ length: Math.min(PARALLEL_PAGES, pages - page) }, (_, offset) => pageOf(ids, page + offset, false));
        for (const result of await Promise.all(group)) {
          if (result.error) throw new Error(`Loading prices failed: ${result.error.message}`);
          rows.push(...(result.data ?? []));
        }
      }
      return rows;
    }),
  );

  for (const rows of chunkRows) {
    for (const row of rows) {
      const bars = barsByStock.get(row.stock_id) ?? [];
      bars.push({ trade_date: row.trade_date, close: Number(row.close), volume: row.volume === null ? null : Number(row.volume) });
      barsByStock.set(row.stock_id, bars);
    }
  }
  return barsByStock;
}
