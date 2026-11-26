// The stocks anyone holds or watches: jobs only spend time and LLM calls on these.
import { getServiceClient } from './server';
import { MatchableStock } from '@/lib/matching/matcher';

export interface TrackedStock extends MatchableStock {
  sector: string | null;
}

// Every stock someone holds or watches. Jobs only spend time and LLM calls on these.
export async function getTrackedStocks(): Promise<TrackedStock[]> {
  const db = getServiceClient();
  const [holdingsResult, watchlistResult] = await Promise.all([
    db.from('holdings').select('stock_id'),
    db.from('watchlist').select('stock_id'),
  ]);
  const ids = new Set<number>();
  for (const row of [...(holdingsResult.data ?? []), ...(watchlistResult.data ?? [])]) ids.add(row.stock_id);
  if (ids.size === 0) return [];

  const { data } = await db
    .from('stocks')
    .select('id, symbol, name, sector, aliases')
    .in('id', Array.from(ids))
    .eq('is_active', true);
  return (data ?? []).map((row) => ({ ...row, aliases: row.aliases ?? [] }));
}

export async function getTrackedStockIds(): Promise<number[]> {
  return (await getTrackedStocks()).map((stock) => stock.id);
}
