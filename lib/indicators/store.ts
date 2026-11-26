// Loads price rows for indicator maths and saves the results -> indicators_daily.
import { getServiceClient } from '@/lib/db/server';
import { computeLatestIndicators, PriceRow } from './compute';

const HISTORY_ROWS = 300;

export async function loadPriceRows(stockId: number, limit = HISTORY_ROWS): Promise<PriceRow[]> {
  const db = getServiceClient();
  const { data } = await db
    .from('price_daily')
    .select('trade_date, open, high, low, close, volume')
    .eq('stock_id', stockId)
    .not('close', 'is', null)
    .order('trade_date', { ascending: false })
    .limit(limit);
  return (data ?? []).reverse().map((row) => ({ ...row, close: Number(row.close) }));
}

// Recomputes the latest indicator row for each stock and upserts it.
export async function refreshIndicators(stockIds: number[]): Promise<number> {
  const db = getServiceClient();
  let updated = 0;
  for (const stockId of stockIds) {
    const rows = await loadPriceRows(stockId);
    const latest = computeLatestIndicators(rows);
    if (!latest) continue;
    const { error } = await db.from('indicators_daily').upsert({ stock_id: stockId, ...latest });
    if (!error) updated += 1;
  }
  return updated;
}
