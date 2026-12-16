// Reads world prices and works out each one's 20-day trend (World page, digest, bot).
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { COMMODITIES, isMonthly } from './catalogue';
import { CommodityTrend, commodityTrend, PricePoint } from './trend';

const HISTORY_DAYS = 100; // about 3 months: enough for the 20-day trend and the small chart, and under Supabase's 1000-row limit
const MONTHLY_HISTORY_DAYS = 400; // monthly prices arrive about a month late: a year of them for the trend and the chart

// Works with the service client (jobs) and the signed-in user's client (pages). Returns trends in catalogue order.
export async function loadCommodityTrends(client: SupabaseClient): Promise<CommodityTrend[]> {
  const { data } = await client
    .from('commodity_prices')
    .select('code, trade_date, close')
    .gte('trade_date', addDays(todaySLT(), -HISTORY_DAYS))
    .order('trade_date', { ascending: true });

  // Monthly prices (FRED) have only a few rows in 100 days, so read a longer stretch of those separately.
  const monthlyCodes = COMMODITIES.filter(isMonthly).map((commodity) => commodity.code);
  const { data: monthlyData } =
    monthlyCodes.length > 0
      ? await client
          .from('commodity_prices')
          .select('code, trade_date, close')
          .in('code', monthlyCodes)
          .gte('trade_date', addDays(todaySLT(), -MONTHLY_HISTORY_DAYS))
          .order('trade_date', { ascending: true })
      : { data: [] };

  const pointsByCode = new Map<string, PricePoint[]>();
  const rows = [...(data ?? []).filter((row) => !monthlyCodes.includes(row.code)), ...(monthlyData ?? [])];
  for (const row of rows) {
    const points = pointsByCode.get(row.code) ?? [];
    points.push({ date: row.trade_date, close: Number(row.close) });
    pointsByCode.set(row.code, points);
  }
  return COMMODITIES.map((commodity) => commodityTrend(commodity, pointsByCode.get(commodity.code) ?? []));
}
