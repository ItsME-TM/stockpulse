// Loads the company-facts inputs for the stocks being analysed, in a few bulk queries (one set per analyze run).
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { loadScreenerRows } from '@/lib/risk/load';
import { sectorAverages } from '@/lib/fundamentals/explain';
import { loadQuality } from '@/lib/quality/load';
import { loadDealings } from '@/lib/directors/load';
import { summariseByStock } from '@/lib/directors/dealings';
import { FLOW_WINDOW_DAYS, FlowSummary, summariseFlows } from '@/lib/market/flows';
import { ActivityFlag, FactsInput, HolderMove } from './facts-score';

const DEALINGS_DAYS = 90;
const HOLDER_MOVE_DAYS = 120; // top-20 lists come out quarterly
const ACTIVITY_DAYS = 14;

export interface FactsContext {
  byStock: Map<number, FactsInput>;
  flows: FlowSummary | null;
}

// Each source is optional: if one fails (or its migration was not run) the others still count.
async function safely<T>(load: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await load();
  } catch (error) {
    console.error('facts-load', error);
    return fallback;
  }
}

export async function loadFactsContext(db: SupabaseClient, stockIds: number[]): Promise<FactsContext> {
  if (stockIds.length === 0) return { byStock: new Map(), flows: null };
  const today = todaySLT();
  const [rows, quality, dealings, holderMoves, activity, flowRows] = await Promise.all([
    safely(() => loadScreenerRows(), []),
    safely(() => loadQuality(db, stockIds), new Map()),
    safely(() => loadDealings(db, { since: addDays(today, -DEALINGS_DAYS), stockIds }), []),
    safely(async () => {
      const { data } = await db
        .from('holder_moves')
        .select('stock_id, holder_name, move, pct_before, pct_after, published_on, as_of')
        .in('stock_id', stockIds)
        .gte('as_of', addDays(today, -HOLDER_MOVE_DAYS));
      return (data ?? []) as any[];
    }, []),
    safely(async () => {
      const { data } = await db
        .from('activity_signals')
        .select('stock_id, signal_type, risk_level')
        .in('stock_id', stockIds)
        .gte('trade_date', addDays(today, -ACTIVITY_DAYS));
      return (data ?? []) as any[];
    }, []),
    safely(async () => {
      const { data } = await db.from('market_daily').select('trade_date, foreign_net').not('foreign_net', 'is', null).order('trade_date', { ascending: false }).limit(FLOW_WINDOW_DAYS);
      return (data ?? []) as any[];
    }, []),
  ]);

  const rowById = new Map(rows.map((row) => [row.id, row]));
  const medianPeBySector = new Map<string, number | null>();
  const dealingById = new Map(summariseByStock(dealings).map((summary) => [summary.stockId, summary]));
  const movesById = new Map<number, HolderMove[]>();
  for (const move of holderMoves) {
    const list = movesById.get(move.stock_id) ?? [];
    list.push({ move: move.move, pctBefore: move.pct_before === null ? null : Number(move.pct_before), pctAfter: move.pct_after === null ? null : Number(move.pct_after), holderName: move.holder_name });
    movesById.set(move.stock_id, list);
  }
  const activityById = new Map<number, ActivityFlag[]>();
  for (const flag of activity) {
    const list = activityById.get(flag.stock_id) ?? [];
    list.push({ type: flag.signal_type, riskLevel: flag.risk_level });
    activityById.set(flag.stock_id, list);
  }

  const byStock = new Map<number, FactsInput>();
  for (const stockId of stockIds) {
    const row = rowById.get(stockId) ?? null;
    let medianPe: number | null = null;
    if (row?.sector) {
      if (!medianPeBySector.has(row.sector)) medianPeBySector.set(row.sector, sectorAverages(rows, row.sector).medianPe);
      medianPe = medianPeBySector.get(row.sector) ?? null;
    }
    byStock.set(stockId, {
      row,
      sectorMedianPe: medianPe,
      quality: quality.get(stockId) ?? null,
      dealing: dealingById.get(stockId) ?? null,
      holderMoves: movesById.get(stockId) ?? [],
      activity: activityById.get(stockId) ?? [],
    });
  }

  const flowDays = flowRows.reverse().map((row) => ({ date: row.trade_date as string, net: Number(row.foreign_net) }));
  return { byStock, flows: flowDays.length > 0 ? summariseFlows(flowDays) : null };
}
