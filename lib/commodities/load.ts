// Reads world prices and works out each one's 20-day trend (World page, digest, bot).
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { COMMODITIES } from './catalogue';
import { CommodityTrend, commodityTrend, PricePoint } from './trend';

const HISTORY_DAYS = 100; // about 3 months: enough for the 20-day trend and the small chart, and under Supabase's 1000-row limit

// Works with the service client (jobs) and the signed-in user's client (pages). Returns trends in catalogue order.
export async function loadCommodityTrends(client: SupabaseClient): Promise<CommodityTrend[]> {
  const { data } = await client
    .from('commodity_prices')
    .select('code, trade_date, close')
    .gte('trade_date', addDays(todaySLT(), -HISTORY_DAYS))
    .order('trade_date', { ascending: true });

  const pointsByCode = new Map<string, PricePoint[]>();
  for (const row of data ?? []) {
    const points = pointsByCode.get(row.code) ?? [];
    points.push({ date: row.trade_date, close: Number(row.close) });
    pointsByCode.set(row.code, points);
  }
  return COMMODITIES.map((commodity) => commodityTrend(commodity, pointsByCode.get(commodity.code) ?? []));
}
