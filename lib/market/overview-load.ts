// Reads the dashboard's one-day breadth: how many stocks rose and fell between the two latest trading days.
import { SupabaseClient } from '@supabase/supabase-js';
import { DayBreadth, dayBreadth } from './overview';

export async function loadDayBreadth(client: SupabaseClient): Promise<DayBreadth | null> {
  const { data: latestRows } = await client.from('price_daily').select('trade_date').order('trade_date', { ascending: false }).limit(1);
  const latestDate = latestRows?.[0]?.trade_date as string | undefined;
  if (!latestDate) return null;
  const { data: priorRows } = await client.from('price_daily').select('trade_date').lt('trade_date', latestDate).order('trade_date', { ascending: false }).limit(1);
  const priorDate = priorRows?.[0]?.trade_date as string | undefined;
  if (!priorDate) return null;
  // About 300 listed stocks x 2 days: under Supabase's 1000-row limit.
  const { data: rows } = await client.from('price_daily').select('stock_id, trade_date, close').in('trade_date', [latestDate, priorDate]).limit(1000);
  return dayBreadth(
    (rows ?? []).filter((row) => row.close !== null).map((row) => ({ stockId: Number(row.stock_id), date: row.trade_date as string, close: Number(row.close) })),
    latestDate,
    priorDate,
  );
}
