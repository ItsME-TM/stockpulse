// Loads price rows for indicator maths and saves the results -> indicators_daily.
import { getServiceClient } from '@/lib/db/server';
import { computeLatestIndicators, PriceRow } from './compute';
import { adjustmentFactors } from '@/lib/actions/actions';
import { loadShareActions } from '@/lib/actions/load';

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
  const rows: PriceRow[] = (data ?? []).reverse().map((row) => ({ ...row, close: Number(row.close) }));
  return adjustForShareActions(stockId, rows);
}

// Prices before a split / bonus / rights issue are scaled to today's share count, so RSI and moving averages
// don't read a split as a crash.
async function adjustForShareActions(stockId: number, rows: PriceRow[]): Promise<PriceRow[]> {
  const actions = (await loadShareActions(getServiceClient(), [stockId])).get(stockId) ?? [];
  if (actions.length === 0) return rows;
  const factors = adjustmentFactors(
    rows.map((row) => [row.trade_date, row.close]),
    actions,
  );
  const scale = (value: number | null, factor: number) => (value === null ? null : Number(value) * factor);
  return rows.map((row, index) => ({
    ...row,
    open: scale(row.open, factors[index]),
    high: scale(row.high, factors[index]),
    low: scale(row.low, factors[index]),
    close: row.close * factors[index],
  }));
}

// Recomputes the latest indicator row for each stock and upserts it.
export async function refreshIndicators(stockIds: number[]): Promise<number> {
  const db = getServiceClient();
  let updated = 0;
  for (const stockId of stockIds) {
    const rows = await loadPriceRows(stockId);
    const latest = computeLatestIndicators(rows);
    if (!latest) continue;
    let { error } = await db.from('indicators_daily').upsert({ stock_id: stockId, ...latest });
    if (error && error.message.includes('sma200')) {
      // Migration 0017 (the sma200 column) not run yet: save the rest, as before.
      const withoutSma200 = { ...latest, sma200: undefined }; // undefined fields are left out of the request
      ({ error } = await db.from('indicators_daily').upsert({ stock_id: stockId, ...withoutSma200 }));
    }
    if (!error) updated += 1;
  }
  return updated;
}
