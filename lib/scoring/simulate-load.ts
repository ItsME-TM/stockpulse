// Loads a year of signals and prices and replays "following the AI" (cached for an hour).
import { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { getServiceClient } from '@/lib/db/server';
import { ANALYSIS_CACHE_SECONDS, ANALYSIS_TAG } from '@/lib/db/cache';
import { addDays, todaySLT } from '@/lib/dates';
import { DIVIDEND_TAX_PCT } from '@/lib/events/income';
import { loadAspi } from '@/lib/performance/load';
import { simulateFollowingAi, SimulationResult } from './simulate';
import { fillForward } from './total-return';
import { loadTotalReturns } from './total-return-load';

const LOOKBACK_DAYS = 365;
const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request
const MAX_PAGES = 20;
const PRICE_LEAD_DAYS = 30; // finds the last price of a stock that did not trade on the first day

async function loadSignals(client: SupabaseClient, since: string): Promise<Map<number, [string, string][]>> {
  const signals = new Map<number, [string, string][]>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await client
      .from('stock_analysis')
      .select('stock_id, analysis_date, signal')
      .gte('analysis_date', since)
      .order('analysis_date', { ascending: true })
      .order('stock_id', { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    for (const row of data ?? []) {
      const list = signals.get(row.stock_id) ?? [];
      list.push([row.analysis_date, row.signal]);
      signals.set(row.stock_id, list);
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return signals;
}

async function replay(client: SupabaseClient): Promise<SimulationResult | null> {
  const since = addDays(todaySLT(), -LOOKBACK_DAYS);
  const signals = await loadSignals(client, since);
  if (signals.size === 0) return null;
  const firstDate = Array.from(signals.values()).reduce((earliest, list) => (list[0][0] < earliest ? list[0][0] : earliest), todaySLT());
  // Splits undone, dividends counted after tax (this is about money in your pocket).
  const [returns, aspi] = await Promise.all([
    loadTotalReturns(client, Array.from(signals.keys()), addDays(firstDate, -PRICE_LEAD_DAYS), DIVIDEND_TAX_PCT),
    loadAspi(client, firstDate),
  ]);
  const dates = aspi.map(([date]) => date).filter((date) => date >= firstDate);
  const closes = new Map(Array.from(returns, ([stockId, series]) => [stockId, fillForward(series, dates)] as [number, [string, number][]]));
  return simulateFollowingAi({ signals, closes, aspi, dates });
}

// The last year of AI signals replayed as a paper portfolio (Accuracy page, /aitest). Heavy, and it only changes when new
// signals are written, so it is shared for an hour (the analyze-stocks job clears it).
export const loadAiSimulation = unstable_cache(async () => replay(getServiceClient()), ['ai-simulation'], {
  revalidate: ANALYSIS_CACHE_SECONDS,
  tags: [ANALYSIS_TAG],
});
