// Loads what the trader rules need: each rule stock's recent adjusted closes (RSI, moving averages) and, for trailing
// stops, the highest close of every holding since you bought it. Only called when you have one of those rules.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { loadPriceRows } from '@/lib/indicators/store';
import { loadShareActions } from '@/lib/actions/load';
import { currentRunStart, HoldingPeak, RunTrade, technicalSnapshot, TechnicalSnapshot } from './technical';

const TECHNICAL_ROWS = 260; // the 200-day average plus a little; RSI needs far less
const DEFAULT_PEAK_DAYS = 365; // a holding with no buy date: look back a year

async function adjustedCloses(stockId: number): Promise<[string, number][]> {
  const rows = await loadPriceRows(stockId, TECHNICAL_ROWS);
  return rows.map((row) => [row.trade_date, row.close]);
}

export async function loadTechnicals(stockIds: number[]): Promise<Map<number, TechnicalSnapshot>> {
  const technicals = new Map<number, TechnicalSnapshot>();
  await Promise.all(
    Array.from(new Set(stockIds)).map(async (stockId) => {
      const snapshot = technicalSnapshot(await adjustedCloses(stockId));
      if (snapshot) technicals.set(stockId, snapshot);
    }),
  );
  return technicals;
}

// The day each holding started: the buy date you typed, else the start of your current run of trades, else a year ago.
async function holdingStarts(client: SupabaseClient, stockIds: number[], userId?: string): Promise<Map<number, string>> {
  let holdingsQuery = client.from('holdings').select('stock_id, bought_on').in('stock_id', stockIds);
  let tradesQuery = client.from('transactions').select('stock_id, trade_date, kind, quantity').in('stock_id', stockIds).order('trade_date').order('id');
  if (userId) {
    holdingsQuery = holdingsQuery.eq('user_id', userId);
    tradesQuery = tradesQuery.eq('user_id', userId);
  }
  const [{ data: holdings }, { data: trades }] = await Promise.all([holdingsQuery, tradesQuery]);

  const tradesByStock = new Map<number, RunTrade[]>();
  for (const row of trades ?? []) {
    const list = tradesByStock.get(row.stock_id) ?? [];
    list.push({ tradeDate: row.trade_date, kind: row.kind, quantity: row.quantity === null ? null : Number(row.quantity) });
    tradesByStock.set(row.stock_id, list);
  }
  const fallback = addDays(todaySLT(), -DEFAULT_PEAK_DAYS);
  const starts = new Map<number, string>();
  for (const stockId of stockIds) {
    const boughtOn = (holdings ?? []).find((row) => row.stock_id === stockId)?.bought_on ?? null;
    starts.set(stockId, boughtOn ?? currentRunStart(tradesByStock.get(stockId) ?? []) ?? fallback);
  }
  return starts;
}

// Highest close in an adjusted series on or after `since`.
function peakOf(series: [string, number][], since: string): HoldingPeak | null {
  let peak: HoldingPeak | null = null;
  for (const [date, close] of series) {
    if (date < since) continue;
    if (!peak || close >= peak.highestClose) peak = { highestClose: close, highestOn: date, since };
  }
  return peak;
}

// One call (highest_closes, migration 0017) for most holdings. A stock with a split / bonus since you bought has older
// prices on a different share count, so its peak comes from the adjusted series instead (as before the migration).
export async function loadHoldingPeaks(client: SupabaseClient, stockIds: number[], userId?: string): Promise<Map<number, HoldingPeak>> {
  const peaks = new Map<number, HoldingPeak>();
  if (stockIds.length === 0) return peaks;
  const [starts, actions] = await Promise.all([holdingStarts(client, stockIds, userId), loadShareActions(client, stockIds)]);

  const needsAdjusting = new Set(stockIds.filter((stockId) => (actions.get(stockId) ?? []).some((action) => action.exDate > (starts.get(stockId) ?? ''))));
  const simple = stockIds.filter((stockId) => !needsAdjusting.has(stockId));

  if (simple.length > 0) {
    const { data, error } = await client.rpc('highest_closes', { p_stock_ids: simple, p_from_dates: simple.map((stockId) => starts.get(stockId)) });
    if (error) {
      simple.forEach((stockId) => needsAdjusting.add(stockId));
    } else {
      for (const row of (data ?? []) as { stock_id: number; highest_close: number | string; highest_on: string }[]) {
        const stockId = Number(row.stock_id);
        peaks.set(stockId, { highestClose: Number(row.highest_close), highestOn: row.highest_on, since: starts.get(stockId) ?? row.highest_on });
      }
    }
  }

  await Promise.all(
    Array.from(needsAdjusting).map(async (stockId) => {
      const peak = peakOf(await adjustedCloses(stockId), starts.get(stockId) ?? '');
      if (peak) peaks.set(stockId, peak);
    }),
  );
  return peaks;
}
