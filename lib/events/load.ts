// Reads corporate events (dividends, AGMs ...): the calendar for your stocks and raw rows for given stocks.
import { SupabaseClient } from '@supabase/supabase-js';
import { todaySLT } from '@/lib/dates';
import { CorporateEventRow, dividendsLastYear, upcomingEvents, UpcomingItem } from './calendar';

export interface CalendarData {
  upcoming: UpcomingItem[];
  yearlyDividendIncome: number; // last 12 months of cash dividends x the shares held now
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Coming dividends, payments and AGMs for one user's held and watched stocks.
// Website: the user's own client (RLS). Telegram bot and digest: the service client with userId.
export async function loadCalendar(client: SupabaseClient, userId?: string): Promise<CalendarData> {
  let holdingsQuery = client.from('holdings').select('stock_id, quantity');
  let watchQuery = client.from('watchlist').select('stock_id');
  if (userId) {
    holdingsQuery = holdingsQuery.eq('user_id', userId);
    watchQuery = watchQuery.eq('user_id', userId);
  }
  const [{ data: holdings }, { data: watched }] = await Promise.all([holdingsQuery, watchQuery]);
  const sharesHeld = new Map<number, number>((holdings ?? []).map((row) => [row.stock_id as number, Number(row.quantity)]));
  const stockIds = Array.from(new Set([...sharesHeld.keys(), ...(watched ?? []).map((row) => row.stock_id as number)]));
  if (stockIds.length === 0) return { upcoming: [], yearlyDividendIncome: 0 };

  const events = await loadEventRows(client, stockIds);
  const today = todaySLT();
  return { upcoming: upcomingEvents(events, today, sharesHeld), yearlyDividendIncome: dividendsLastYear(events, today, sharesHeld) };
}

// Corporate events of some stocks (shared by the calendar and the dividend income plan).
export async function loadEventRows(client: SupabaseClient, stockIds: number[], kind?: string): Promise<CorporateEventRow[]> {
  if (stockIds.length === 0) return [];
  let query = client
    .from('corporate_events')
    .select('announcement_id, stock_id, kind, announced_on, xd_date, payment_date, event_date, amount_per_share, remarks, url, stocks(symbol)')
    .in('stock_id', stockIds)
    .limit(1000);
  if (kind) query = query.eq('kind', kind);
  const { data } = await query;
  return (data ?? []).map((row: any) => {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    return {
      announcementId: Number(row.announcement_id),
      stockId: row.stock_id,
      symbol: stock?.symbol ?? '?',
      kind: row.kind,
      announcedOn: row.announced_on,
      xdDate: row.xd_date,
      paymentDate: row.payment_date,
      eventDate: row.event_date,
      amountPerShare: numberOrNull(row.amount_per_share),
      remarks: row.remarks,
      url: row.url,
    };
  });
}
