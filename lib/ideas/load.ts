// Gathers everything the idea finder needs (numbers, dealings, sectors, signals, risk flags) and runs it.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { loadScreenerRows } from '@/lib/risk/load';
import { sectorAverages } from '@/lib/fundamentals/explain';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { loadDealings } from '@/lib/directors/load';
import { summariseByStock } from '@/lib/directors/dealings';
import { loadSectorMoves } from '@/lib/market/sectors-load';
import { normalizeSector } from '@/lib/macro/factors';
import { loadEvidenceLines } from '@/lib/evidence/load';
import { findIdeas, Idea } from './ideas';

const DEALINGS_DAYS = 90;
const RISK_FLAG_DAYS = 14;
const SIGNAL_DAYS = 10;

async function latestSignals(client: SupabaseClient): Promise<Map<number, string>> {
  const { data } = await client
    .from('stock_analysis')
    .select('stock_id, signal, analysis_date')
    .gte('analysis_date', addDays(todaySLT(), -SIGNAL_DAYS))
    .order('analysis_date', { ascending: false })
    .limit(1000);
  const signals = new Map<number, string>();
  for (const row of data ?? []) {
    if (!signals.has(row.stock_id)) signals.set(row.stock_id, row.signal);
  }
  return signals;
}

async function riskFlagged(client: SupabaseClient): Promise<Set<number>> {
  const { data } = await client
    .from('activity_signals')
    .select('stock_id')
    .gte('trade_date', addDays(todaySLT(), -RISK_FLAG_DAYS))
    .in('risk_level', ['high', 'medium']);
  return new Set((data ?? []).map((row) => row.stock_id as number));
}

// TradingView's 30-day average volume x price: about how many rupees trade each day (one query for the market).
async function dailyTurnover(client: SupabaseClient, rows: ScreenerRow[]): Promise<Map<number, number>> {
  const { data } = await client.from('stock_ratios').select('stock_id, avg_volume_30d');
  const priceById = new Map(rows.map((row) => [row.id, row.price]));
  const turnover = new Map<number, number>();
  for (const row of data ?? []) {
    const price = priceById.get(row.stock_id);
    if (row.avg_volume_30d === null || !price) continue;
    turnover.set(row.stock_id, Number(row.avg_volume_30d) * price);
  }
  return turnover;
}

// The idea list for one user (website: the user's client; bot and weekly report: the service client with userId).
export async function loadIdeas(client: SupabaseClient, userId?: string): Promise<Idea[]> {
  const rows = await loadScreenerRows();
  let holdingsQuery = client.from('holdings').select('stock_id');
  if (userId) holdingsQuery = holdingsQuery.eq('user_id', userId);
  const [dealings, sectorHeat, signals, flagged, turnover, { data: holdings }, evidence] = await Promise.all([
    loadDealings(client, { since: addDays(todaySLT(), -DEALINGS_DAYS) }),
    loadSectorMoves(client, userId),
    latestSignals(client),
    riskFlagged(client),
    dailyTurnover(client, rows),
    holdingsQuery,
    loadEvidenceLines(client),
  ]);

  const sectors = new Map<string, ReturnType<typeof sectorAverages>>();
  for (const row of rows) {
    if (row.sector && !sectors.has(row.sector)) sectors.set(row.sector, sectorAverages(rows, row.sector));
  }
  const sectorMonthPct = new Map<string, number>();
  for (const move of sectorHeat.moves) {
    if (move.changes.month !== null) sectorMonthPct.set(normalizeSector(move.sector), move.changes.month);
  }
  return findIdeas(rows, {
    sectorAverages: sectors,
    dealings: new Map(summariseByStock(dealings).map((summary) => [summary.stockId, summary])),
    sectorMonthPct,
    signals,
    riskFlagged: flagged,
    dailyTurnoverRs: turnover,
    heldIds: new Set((holdings ?? []).map((row) => row.stock_id as number)),
    evidence,
  });
}
