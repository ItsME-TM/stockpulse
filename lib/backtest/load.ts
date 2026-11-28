// Reads what the backtester needs (every stock's adjusted daily closes, the ASPI and the cash dividends on file) and
// runs it. Each choice of rule / stocks / rebalance / money is cached until the price data changes, so pressing
// Run again, or a second visitor, doesn't re-read the whole market (about 3 MB).
import { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { addDays, todaySLT } from '@/lib/dates';
import { getServiceClient } from '@/lib/db/server';
import { ANALYSIS_CACHE_SECONDS, MARKET_DATA_TAG } from '@/lib/db/cache';
import { loadAspi } from '@/lib/performance/load';
import { loadAdjustedSeries } from '@/lib/market/series-load';
import { BacktestResult, RebalanceEvery, runBacktest, StockSeries, StrategyKey } from './engine';

const HISTORY_DAYS = 400; // CSE gives about a year of daily prices; a little more covers what the daily job adds later
const DIVIDEND_LOOKBACK_DAYS = 365; // the yield rule needs the 12 months before the first pick

export interface BacktestData {
  stocks: StockSeries[];
  aspi: [string, number][];
  dividends: Map<number, [string, number][]>;
  firstDate: string | null;
  lastDate: string | null;
  error: string | null;
}

export async function loadBacktestData(client: SupabaseClient): Promise<BacktestData> {
  const from = addDays(todaySLT(), -HISTORY_DAYS);
  const [series, aspi, { data: dividendRows }] = await Promise.all([
    loadAdjustedSeries(client, from),
    loadAspi(client, from),
    client
      .from('corporate_events')
      .select('stock_id, xd_date, amount_per_share')
      .eq('kind', 'dividend')
      .gte('xd_date', addDays(from, -DIVIDEND_LOOKBACK_DAYS))
      .not('amount_per_share', 'is', null)
      .limit(5000),
  ]);

  const dividends = new Map<number, [string, number][]>();
  for (const row of dividendRows ?? []) {
    if (!row.xd_date) continue;
    const list = dividends.get(Number(row.stock_id)) ?? [];
    list.push([row.xd_date, Number(row.amount_per_share)]);
    dividends.set(Number(row.stock_id), list);
  }

  return { stocks: series.stocks, aspi, dividends, firstDate: series.firstDate, lastDate: series.lastDate, error: series.error };
}

export interface BacktestOptions {
  strategy: StrategyKey;
  topN: number;
  rebalance: RebalanceEvery;
  capitalRs: number;
}

export interface BacktestRun {
  result: BacktestResult | null;
  stockCount: number;
  firstDate: string | null;
  lastDate: string | null;
  error: string | null;
}

// Thrown (not returned) so a missing database function is never cached: the next visit tries again.
class BacktestDataError extends Error {}

async function runOnce(strategy: StrategyKey, topN: number, rebalance: RebalanceEvery, capitalRs: number): Promise<BacktestRun> {
  // Service client: public market tables, and a cached result must not depend on who asked.
  const data = await loadBacktestData(getServiceClient());
  if (data.error) throw new BacktestDataError(data.error);
  const result = runBacktest({ stocks: data.stocks, aspi: data.aspi, dividends: data.dividends, strategy, topN, rebalance, capitalRs });
  return { result, stockCount: data.stocks.length, firstDate: data.firstDate, lastDate: data.lastDate, error: null };
}

// The arguments are part of the cache key: one entry per choice (128 at most), each small.
const runCached = unstable_cache(runOnce, ['backtest-run'], {
  revalidate: ANALYSIS_CACHE_SECONDS,
  tags: [MARKET_DATA_TAG],
});

export async function loadBacktestRun(options: BacktestOptions): Promise<BacktestRun> {
  try {
    return await runCached(options.strategy, options.topN, options.rebalance, options.capitalRs);
  } catch (error) {
    if (error instanceof BacktestDataError) return { result: null, stockCount: 0, firstDate: null, lastDate: null, error: error.message };
    throw error;
  }
}
