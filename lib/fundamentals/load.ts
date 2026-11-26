// Loads company numbers for the screener and stock pages (shared cache for every user).
import { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { getServiceClient } from '@/lib/db/server';
import { MARKET_CACHE_SECONDS, MARKET_DATA_TAG } from '@/lib/db/cache';
import { ScreenerSource } from './screener';

const STATS_COLUMNS = 'stock_id, last_price, change_pct, market_cap, high_52w, low_52w, beta_aspi, beta_spsl, turnover_ytd, shares_issued, updated_at';
const RATIOS_COLUMNS =
  'stock_id, price, change_pct, market_cap, pe, pbv, eps_ttm, book_value_per_share, dividend_yield_pct, roe_pct, debt_to_equity, revenue_growth_pct, profit_growth_pct, high_52w, low_52w, beta_1y, currency, updated_at';
const FUNDAMENTALS_COLUMNS =
  'stock_id, period_end, months, eps_ttm, eps_basis, nav_per_share, roe_pct, profit_growth_pct, revenue_growth_pct, revenue_ttm, profit_ttm, currency, source_url';

interface DailyClose {
  close: number;
  changePct: number | null;
}

async function latestTradeDate(client: SupabaseClient, before?: string): Promise<string | null> {
  let query = client.from('price_daily').select('trade_date').order('trade_date', { ascending: false }).limit(1);
  if (before) query = query.lt('trade_date', before);
  const { data } = await query.maybeSingle();
  return data?.trade_date ?? null;
}

// Last close and day change per stock from the daily price table (filled by the market-data job).
// Used until the stock stats job has filled stock_stats, so the screener is never blank.
// Two trading days of ~300 stocks stay under Supabase's 1000-row limit.
async function loadDailyCloses(client: SupabaseClient): Promise<Map<number, DailyClose>> {
  const closes = new Map<number, DailyClose>();
  const latestDate = await latestTradeDate(client);
  if (!latestDate) return closes;
  const previousDate = await latestTradeDate(client, latestDate);

  const dates = previousDate ? [latestDate, previousDate] : [latestDate];
  const { data } = await client.from('price_daily').select('stock_id, trade_date, close').in('trade_date', dates);
  const previousCloses = new Map<number, number>();
  for (const row of data ?? []) {
    if (row.trade_date === previousDate) previousCloses.set(row.stock_id, Number(row.close));
  }
  for (const row of data ?? []) {
    if (row.trade_date !== latestDate) continue;
    const close = Number(row.close);
    const previousClose = previousCloses.get(row.stock_id);
    const changePct = previousClose ? ((close - previousClose) / previousClose) * 100 : null;
    closes.set(row.stock_id, { close, changePct });
  }
  return closes;
}

// CSE stats win; the daily close and the market cap from the market-data job fill the gaps.
function withFallbacks(stats: Record<string, unknown> | undefined, daily: DailyClose | undefined, marketCap: unknown): Record<string, unknown> | null {
  const merged: Record<string, unknown> = { ...(stats ?? {}) };
  if (merged.last_price == null && daily) merged.last_price = daily.close;
  if (merged.change_pct == null && daily) merged.change_pct = daily.changePct;
  if (merged.market_cap == null && marketCap != null) merged.market_cap = marketCap;
  return Object.keys(merged).length > 0 ? merged : null;
}

// Every active stock with its TradingView ratios, CSE stats and report fundamentals (about 300 rows each, under Supabase's 1000-row limit).
export async function loadScreenerSources(client: SupabaseClient): Promise<ScreenerSource[]> {
  const [{ data: stocks }, { data: stats }, { data: fundamentals }, { data: ratios }, dailyCloses] = await Promise.all([
    client.from('stocks').select('id, symbol, name, sector, board, market_cap').eq('is_active', true),
    client.from('stock_stats').select(STATS_COLUMNS),
    client.from('stock_fundamentals').select(FUNDAMENTALS_COLUMNS),
    client.from('stock_ratios').select(RATIOS_COLUMNS),
    loadDailyCloses(client),
  ]);
  const statsById = new Map((stats ?? []).map((row) => [row.stock_id as number, row as Record<string, unknown>]));
  const fundamentalsById = new Map((fundamentals ?? []).map((row) => [row.stock_id as number, row as Record<string, unknown>]));
  const ratiosById = new Map((ratios ?? []).map((row) => [row.stock_id as number, row as Record<string, unknown>]));

  return (stocks ?? []).map((stock) => ({
    id: stock.id,
    symbol: stock.symbol,
    name: stock.name,
    sector: stock.sector,
    board: stock.board,
    stats: withFallbacks(statsById.get(stock.id), dailyCloses.get(stock.id), stock.market_cap),
    fundamentals: fundamentalsById.get(stock.id) ?? null,
    ratios: ratiosById.get(stock.id) ?? null,
  }));
}

// The same for every user, so it is read once and shared for 10 minutes (the market-data, ratios and stats jobs clear it).
// Read with the service client: these are public market tables, and a cached result must not depend on who asked.
export const loadScreenerSourcesCached = unstable_cache(async () => loadScreenerSources(getServiceClient()), ['screener-sources'], {
  revalidate: MARKET_CACHE_SECONDS,
  tags: [MARKET_DATA_TAG],
});
