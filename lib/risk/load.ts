import { SupabaseClient } from '@supabase/supabase-js';
import { todaySLT } from '@/lib/dates';
import { loadScreenerSources } from '@/lib/fundamentals/load';
import { buildScreenerRow } from '@/lib/fundamentals/screener';
import { RiskPositionInput } from './portfolio';

const VOLUME_DAYS = 30; // trading days used for the average daily volume

// Average shares traded per day over the last 30 trading days, from our own daily prices.
// One small query per holding keeps each under Supabase's 1000-row limit however many holdings there are.
async function averageVolumes(client: SupabaseClient, stockIds: number[]): Promise<Map<number, number>> {
  const averages = new Map<number, number>();
  await Promise.all(
    stockIds.map(async (stockId) => {
      const { data } = await client
        .from('price_daily')
        .select('volume')
        .eq('stock_id', stockId)
        .order('trade_date', { ascending: false })
        .limit(VOLUME_DAYS);
      const volumes = (data ?? []).map((row) => Number(row.volume)).filter((volume) => Number.isFinite(volume));
      if (volumes.length > 0) averages.set(stockId, volumes.reduce((sum, volume) => sum + volume, 0) / volumes.length);
    }),
  );
  return averages;
}

// TradingView's 30-day average volume, for holdings missing from our daily prices.
async function tradingViewVolumes(client: SupabaseClient, stockIds: number[]): Promise<Map<number, number>> {
  const { data } = await client.from('stock_ratios').select('stock_id, avg_volume_30d').in('stock_id', stockIds);
  const volumes = new Map<number, number>();
  for (const row of data ?? []) {
    if (row.avg_volume_30d !== null) volumes.set(row.stock_id, Number(row.avg_volume_30d));
  }
  return volumes;
}

// One user's holdings with price, sector, beta and trading volume, ready for analysePortfolio.
// Website: the user's own client, RLS limits the rows. Telegram bot: the service client, so pass userId.
export async function loadRiskInputs(client: SupabaseClient, userId?: string): Promise<RiskPositionInput[]> {
  let holdingsQuery = client.from('holdings').select('stock_id, quantity, avg_cost');
  if (userId) holdingsQuery = holdingsQuery.eq('user_id', userId);
  const [{ data: holdings }, sources] = await Promise.all([holdingsQuery, loadScreenerSources(client)]);
  const today = todaySLT();
  const rows = sources.map((source) => buildScreenerRow(source, today));
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const stockIds = (holdings ?? []).map((holding) => holding.stock_id as number);
  if (stockIds.length === 0) return [];
  const [ourVolumes, theirVolumes] = await Promise.all([averageVolumes(client, stockIds), tradingViewVolumes(client, stockIds)]);

  const inputs: RiskPositionInput[] = [];
  for (const holding of holdings ?? []) {
    const row = rowById.get(holding.stock_id);
    if (!row) continue; // delisted stock
    inputs.push({
      stockId: row.id,
      symbol: row.symbol,
      name: row.name,
      sector: row.sector,
      quantity: Number(holding.quantity),
      avgCost: Number(holding.avg_cost),
      price: row.price,
      beta: row.betaAspi,
      avgDailyVolume: ourVolumes.get(row.id) ?? theirVolumes.get(row.id) ?? null,
    });
  }
  return inputs;
}
