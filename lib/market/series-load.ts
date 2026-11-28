// Every active stock's daily closes and volumes (one RPC call), adjusted for recorded splits / bonus / rights issues.
// Shared by the backtester and the market breadth card. About 3 MB for the whole market, so callers cache their
// small results rather than this.
import { SupabaseClient } from '@supabase/supabase-js';
import { adjustmentFactors } from '@/lib/actions/actions';
import { loadShareActions } from '@/lib/actions/load';
import { StockSeries } from '@/lib/backtest/engine';

export interface AdjustedSeries {
  stocks: StockSeries[];
  firstDate: string | null;
  lastDate: string | null;
  error: string | null;
}

type RawPoint = [string, number | string | null, number | string | null];

export const SERIES_MISSING = 'The price_series database function is missing: run migration 0016.';

export async function loadAdjustedSeries(client: SupabaseClient, fromDate: string): Promise<AdjustedSeries> {
  const [{ data: seriesRows, error }, { data: stockRows }, actions] = await Promise.all([
    client.rpc('price_series', { p_from: fromDate }),
    client.from('stocks').select('id, symbol').eq('is_active', true),
    loadShareActions(client),
  ]);
  if (error) return { stocks: [], firstDate: null, lastDate: null, error: SERIES_MISSING };

  const symbols = new Map<number, string>((stockRows ?? []).map((row) => [Number(row.id), row.symbol]));
  const stocks: StockSeries[] = [];
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const row of (seriesRows ?? []) as { stock_id: number; series: RawPoint[] }[]) {
    const stockId = Number(row.stock_id);
    const symbol = symbols.get(stockId);
    if (!symbol) continue;
    const raw = row.series.filter((point) => point[1] !== null).map(([date, close, volume]) => [date, Number(close), Number(volume ?? 0)] as [string, number, number]);
    if (raw.length === 0) continue;
    const factors = adjustmentFactors(
      raw.map(([date, close]) => [date, close]),
      actions.get(stockId) ?? [],
    );
    stocks.push({ stockId, symbol, points: raw.map(([date, close, volume], index) => [date, close * factors[index], volume]) });
    if (!firstDate || raw[0][0] < firstDate) firstDate = raw[0][0];
    if (!lastDate || raw[raw.length - 1][0] > lastDate) lastDate = raw[raw.length - 1][0];
  }
  return { stocks, firstDate, lastDate, error: null };
}
