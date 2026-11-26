// Loads holdings with prices, volumes and sectors for the risk page (and the screener rows).
import { SupabaseClient } from '@supabase/supabase-js';
import { todaySLT } from '@/lib/dates';
import { loadScreenerSourcesCached } from '@/lib/fundamentals/load';
import { buildScreenerRow, ScreenerRow } from '@/lib/fundamentals/screener';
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

// Average daily volume per stock: our own daily prices first, TradingView's 30-day average as a fallback.
export async function loadAverageVolumes(client: SupabaseClient, stockIds: number[]): Promise<Map<number, number>> {
  if (stockIds.length === 0) return new Map();
  const [ourVolumes, theirVolumes] = await Promise.all([averageVolumes(client, stockIds), tradingViewVolumes(client, stockIds)]);
  const volumes = new Map(theirVolumes);
  for (const [stockId, volume] of ourVolumes) volumes.set(stockId, volume);
  return volumes;
}

// Every stock's screener row. Whole-market data, shared by all users through the cache.
export async function loadScreenerRows(): Promise<ScreenerRow[]> {
  const today = todaySLT();
  return (await loadScreenerSourcesCached()).map((source) => buildScreenerRow(source, today));
}

// One user's holdings with price, sector, beta and trading volume, ready for analysePortfolio.
// Website: the user's own client, RLS limits the rows. Telegram bot: the service client, so pass userId.
// Pass `preloadedRows` when the caller already loaded the screener rows (saves loading the whole market twice).
export async function loadRiskInputs(client: SupabaseClient, userId?: string, preloadedRows?: ScreenerRow[]): Promise<RiskPositionInput[]> {
  let holdingsQuery = client.from('holdings').select('stock_id, quantity, avg_cost');
  if (userId) holdingsQuery = holdingsQuery.eq('user_id', userId);
  const [{ data: holdings }, rows] = await Promise.all([holdingsQuery, preloadedRows ?? loadScreenerRows()]);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const stockIds = (holdings ?? []).map((holding) => holding.stock_id as number);
  if (stockIds.length === 0) return [];
  const volumes = await loadAverageVolumes(client, stockIds);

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
      avgDailyVolume: volumes.get(row.id) ?? null,
    });
  }
  return inputs;
}

const RISK_FLAG_DAYS = 14;

export interface CandidateExtras {
  avgDailyVolume: number | null;
  signal: string | null;
  signalDate: string | null;
  action: string | null;
  riskFlags: string[]; // recent pump-and-dump warnings from the activity scanner
}

// What else to know about a stock before buying it: trading volume, the latest AI signal and scanner warnings.
export async function loadCandidateExtras(client: SupabaseClient, stockId: number): Promise<CandidateExtras> {
  const since = new Date(Date.now() - RISK_FLAG_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [volumes, { data: analysis }, { data: activity }] = await Promise.all([
    loadAverageVolumes(client, [stockId]),
    client.from('stock_analysis').select('signal, analysis_date, action_for_new_buyer').eq('stock_id', stockId).order('analysis_date', { ascending: false }).limit(1).maybeSingle(),
    client.from('activity_signals').select('trade_date, risk_level, details').eq('stock_id', stockId).gte('trade_date', since).in('risk_level', ['high', 'medium']),
  ]);
  const riskFlags = (activity ?? []).map((row: any) => {
    const reasons = Array.isArray(row.details?.risk_reasons) ? row.details.risk_reasons.join(', ') : '';
    return `${row.trade_date}: ${row.risk_level} pump-and-dump risk${reasons ? ` (${reasons})` : ''}`;
  });
  return {
    avgDailyVolume: volumes.get(stockId) ?? null,
    signal: analysis?.signal ?? null,
    signalDate: analysis?.analysis_date ?? null,
    action: analysis?.action_for_new_buyer ?? null,
    riskFlags,
  };
}
