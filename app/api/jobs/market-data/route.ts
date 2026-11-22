import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStockIds } from '@/lib/db/tracked';
import { refreshIndicators } from '@/lib/indicators/store';
import { todaySLT } from '@/lib/dates';
import { throwIfWriteFailed } from '@/lib/db/write';
import { fetchAllSecurities, fetchIndices, fetchPriceHistory, fetchTradeSummary } from '@/lib/sources/cse';

export const maxDuration = 60;

const BACKFILL_STOCKS_PER_CALL = 5;
const BACKFILL_PERIOD_ONE_YEAR = 5;

// ?backfill=1 : sync the stock master list, then load 1 year of history for tracked stocks
//               (a few stocks per call; returns remaining so the scheduler calls it again).
// default     : store today's end-of-day prices and index levels, then recompute indicators.
const handler = createJobRoute(
  'market-data',
  async (request) => {
    const db = getServiceClient();
    const trackedIds = await getTrackedStockIds();

    if (request.nextUrl.searchParams.get('backfill') === '1') {
      return runBackfill(trackedIds);
    }

    const today = todaySLT();
    const trades = await fetchTradeSummary();
    if (trades.length === 0) return { processed: 0, note: 'tradeSummary returned no data (holiday?)' };

    const { data: stocks } = await db.from('stocks').select('id, symbol');
    const idBySymbol = new Map((stocks ?? []).map((stock) => [stock.symbol, stock.id as number]));

    const priceRows = trades
      .map((trade) => ({ trade, stockId: trade.stockId ?? idBySymbol.get(trade.symbol) }))
      .filter((entry) => entry.stockId && entry.trade.close !== null && idBySymbol.has(entry.trade.symbol))
      .map(({ trade, stockId }) => ({
        stock_id: stockId,
        trade_date: trade.tradeDate ?? today,
        open: trade.open,
        high: trade.high,
        low: trade.low,
        close: trade.close,
        volume: trade.volume,
        turnover: trade.turnover,
        trades: trade.trades,
      }));
    if (priceRows.length > 0) {
      const { error: pricesError } = await db.from('price_daily').upsert(priceRows);
      throwIfWriteFailed(pricesError, 'Saving prices');
    }

    const indices = await fetchIndices();
    if (indices.length > 0) {
      const { error: indicesError } = await db.from('index_daily').upsert(
        indices.map((point) => ({
          index_code: point.indexCode,
          trade_date: point.tradeDate ?? today,
          value: point.value,
          change_pct: point.changePct,
          turnover: point.turnover,
        })),
      );
      throwIfWriteFailed(indicesError, 'Saving indices');
    }

    const indicatorCount = await refreshIndicators(trackedIds);
    return { processed: priceRows.length, note: `${indices.length} indices, ${indicatorCount} indicator rows` };
  },
  { tradingDayOnly: true },
);

async function runBackfill(trackedIds: number[]) {
  const db = getServiceClient();

  const securities = await fetchAllSecurities();
  if (securities.length > 0) {
    const { error: stocksError } = await db
      .from('stocks')
      .upsert(securities.map((security) => ({ id: security.id, symbol: security.symbol, name: security.name })));
    throwIfWriteFailed(stocksError, 'Saving stocks');
  }

  // A stock still needs history when it has no price rows yet.
  const needing: number[] = [];
  for (const stockId of trackedIds) {
    const { count } = await db.from('price_daily').select('stock_id', { count: 'exact', head: true }).eq('stock_id', stockId);
    if (!count) needing.push(stockId);
  }

  const batch = needing.slice(0, BACKFILL_STOCKS_PER_CALL);
  for (const stockId of batch) {
    const history = await fetchPriceHistory(stockId, BACKFILL_PERIOD_ONE_YEAR);
    if (history.length === 0) continue;
    const { error: historyError } = await db.from('price_daily').upsert(
      history.map((point) => ({
        stock_id: stockId,
        trade_date: point.date,
        open: point.open,
        high: point.high,
        low: point.low,
        close: point.close,
        volume: point.volume,
      })),
    );
    throwIfWriteFailed(historyError, 'Saving price history');
  }
  await refreshIndicators(batch);
  return { processed: batch.length, remaining: Math.max(0, needing.length - batch.length), note: `${securities.length} securities synced` };
}

export { handler as GET, handler as POST };
