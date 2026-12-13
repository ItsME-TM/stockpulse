// Reads what the dashboard master charts need: a year of the ASPI and S&P SL20, world prices, foreign net buying,
// and your holdings' closing prices, all lined up on the CSE's trading days.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { loadCloses } from '@/lib/performance/load';
import { alignAsOf, alignExact, DatedValues, driverFor, MasterData, WORLD_CODES, WorldCode } from './master-charts';

const CALENDAR_DAYS = 380; // a little over a year, for the 1Y range

function toSeries(rows: { trade_date: unknown; value: unknown }[] | null): DatedValues {
  return (rows ?? []).filter((row) => row.value !== null && Number.isFinite(Number(row.value))).map((row) => [String(row.trade_date), Number(row.value)]);
}

export async function loadMasterData(client: SupabaseClient, holdings: { stockId: number; symbol: string; sector: string | null }[]): Promise<MasterData> {
  const start = addDays(todaySLT(), -CALENDAR_DAYS);
  const indexQuery = (code: string) =>
    client.from('index_daily').select('trade_date, value').eq('index_code', code).gte('trade_date', start).order('trade_date').limit(1000);
  // One query per world price: each stays under Supabase's 1000-row limit.
  const worldQuery = (code: WorldCode) =>
    client.from('commodity_prices').select('trade_date, value:close').eq('code', code).gte('trade_date', addDays(start, -10)).order('trade_date').limit(1000);

  const [{ data: aspiRows }, { data: sl20Rows }, { data: flowRows }, worldRows, closes] = await Promise.all([
    indexQuery('ASPI'),
    indexQuery('SPSL20'),
    client.from('market_daily').select('trade_date, value:foreign_net').gte('trade_date', start).order('trade_date').limit(1000),
    Promise.all(WORLD_CODES.map((code) => worldQuery(code))),
    loadCloses(
      client,
      holdings.map((holding) => holding.stockId),
      start,
    ),
  ]);

  const aspi = toSeries(aspiRows);
  const dates = aspi.map(([date]) => date);
  return {
    dates,
    aspi: aspi.map(([, value]) => value),
    sl20: alignExact(dates, toSeries(sl20Rows)),
    foreignNet: alignExact(dates, toSeries(flowRows)),
    world: Object.fromEntries(WORLD_CODES.map((code, index) => [code, alignAsOf(dates, toSeries(worldRows[index].data))])) as Record<WorldCode, (number | null)[]>,
    stocks: holdings.map((holding) => {
      const driver = driverFor(holding.symbol, holding.sector);
      return {
        ...holding,
        driver: driver.code,
        driverWhy: driver.why,
        closes: alignAsOf(dates, closes.get(holding.stockId) ?? []), // a day without trades keeps the last price
      };
    }),
  };
}
