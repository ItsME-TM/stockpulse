// Reads what the backtester needs: every stock's daily closes (one RPC call), adjusted for recorded splits / bonus /
// rights issues, the ASPI and the cash dividends on file.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { adjustmentFactors } from '@/lib/actions/actions';
import { loadShareActions } from '@/lib/actions/load';
import { loadAspi } from '@/lib/performance/load';
import { StockSeries } from './engine';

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

type RawPoint = [string, number | string | null, number | string | null];

export async function loadBacktestData(client: SupabaseClient): Promise<BacktestData> {
  const from = addDays(todaySLT(), -HISTORY_DAYS);
  const [{ data: seriesRows, error }, { data: stockRows }, actions, aspi, { data: dividendRows }] = await Promise.all([
    client.rpc('price_series', { p_from: from }),
    client.from('stocks').select('id, symbol').eq('is_active', true),
    loadShareActions(client),
    loadAspi(client, from),
    client
      .from('corporate_events')
      .select('stock_id, xd_date, amount_per_share')
      .eq('kind', 'dividend')
      .gte('xd_date', addDays(from, -DIVIDEND_LOOKBACK_DAYS))
      .not('amount_per_share', 'is', null)
      .limit(5000),
  ]);
  const empty: BacktestData = { stocks: [], aspi, dividends: new Map(), firstDate: null, lastDate: null, error: null };
  if (error) return { ...empty, error: 'The price_series database function is missing: run migration 0016.' };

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

  const dividends = new Map<number, [string, number][]>();
  for (const row of dividendRows ?? []) {
    if (!row.xd_date) continue;
    const list = dividends.get(Number(row.stock_id)) ?? [];
    list.push([row.xd_date, Number(row.amount_per_share)]);
    dividends.set(Number(row.stock_id), list);
  }

  return { stocks, aspi, dividends, firstDate, lastDate, error: null };
}
