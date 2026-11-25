import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { PERIODS, periodDates, sectorMoves, SectorMove } from './sectors';

const ASPI_CODE = 'ASPI';
const CALENDAR_DAYS_BACK = 120; // a bit more than 63 trading days
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;

// Closes for every stock on only the four dates needed (now, 1 week, 1 month, 3 months ago): a few small queries.
// Website: the user's client (RLS). Telegram bot: the service client with userId, so "your sectors" are the owner's.
export async function loadSectorMoves(client: SupabaseClient, userId?: string): Promise<{ moves: SectorMove[]; asOf: string | null }> {
  const { data: indexRows } = await client
    .from('index_daily')
    .select('trade_date')
    .eq('index_code', ASPI_CODE)
    .gte('trade_date', addDays(todaySLT(), -CALENDAR_DAYS_BACK))
    .order('trade_date', { ascending: true });
  const dates = periodDates((indexRows ?? []).map((row) => row.trade_date as string));
  if (!dates) return { moves: [], asOf: null };

  const wanted = [dates.now, ...PERIODS.map((period) => dates.past[period.key])].filter((date): date is string => date !== null);
  const closes = new Map<string, Map<number, number>>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await client
      .from('price_daily')
      .select('stock_id, trade_date, close')
      .in('trade_date', wanted)
      .not('close', 'is', null)
      .order('stock_id')
      .order('trade_date')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    for (const row of data ?? []) {
      const day = closes.get(row.trade_date) ?? new Map<number, number>();
      day.set(row.stock_id, Number(row.close));
      closes.set(row.trade_date, day);
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }

  let holdingsQuery = client.from('holdings').select('stocks(sector)');
  if (userId) holdingsQuery = holdingsQuery.eq('user_id', userId);
  const [{ data: stocks }, { data: holdings }] = await Promise.all([client.from('stocks').select('id, sector').eq('is_active', true), holdingsQuery]);
  const heldSectors = new Set<string>();
  for (const row of (holdings ?? []) as any[]) {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    if (stock?.sector) heldSectors.add(stock.sector);
  }
  return { moves: sectorMoves(stocks ?? [], closes, dates, heldSectors), asOf: dates.now };
}
