// Job: TradingView ratios (P/E, P/BV, yield, 30-day volume) for every stock -> stock_ratios.
import { createJobRoute } from '@/lib/jobs/runner';
import { clearCache, MARKET_DATA_TAG } from '@/lib/db/cache';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { fetchTradingViewRatios } from '@/lib/sources/tradingview';

export const maxDuration = 60;

const MISSING_SYMBOLS_IN_NOTE = 60; // enough to list them all today (39) without flooding the job log

// P/E, P/BV, EPS, book value, dividend yield ... for every CSE stock from one TradingView screener request
// -> stock_ratios. One row per stock is overwritten each run (upsert), so the table never grows.
const handler = createJobRoute(
  'ratios',
  async () => {
    const db = getServiceClient();
    const [ratios, { data: stocks }] = await Promise.all([fetchTradingViewRatios(), db.from('stocks').select('id, symbol').eq('is_active', true)]);
    if (ratios.length === 0) throw new Error('TradingView returned no CSE stocks (the screener format may have changed)');

    const stockIdBySymbol = new Map((stocks ?? []).map((stock) => [stock.symbol as string, stock.id as number]));
    const updatedAt = new Date().toISOString();
    const rows = [];
    for (const entry of ratios) {
      const stockId = stockIdBySymbol.get(entry.symbol);
      if (stockId === undefined) continue; // delisted or not in our stock list yet
      const { symbol: _symbol, ...values } = entry;
      rows.push({ stock_id: stockId, ...values, source: 'tradingview', updated_at: updatedAt });
    }

    const { error } = await db.from('stock_ratios').upsert(rows);
    throwIfWriteFailed(error, 'Saving stock ratios');

    // Usually preference shares, other share classes and suspended companies: TradingView lists only some of them.
    const coveredSymbols = new Set(ratios.map((entry) => entry.symbol));
    const missing = (stocks ?? []).map((stock) => stock.symbol as string).filter((symbol) => !coveredSymbols.has(symbol)).sort();
    const missingList = missing.slice(0, MISSING_SYMBOLS_IN_NOTE).join(', ');
    clearCache(MARKET_DATA_TAG);
    return { processed: rows.length, note: `${ratios.length} from TradingView; ${missing.length} of our stocks not covered: ${missingList}` };
  },
  { tradingDayOnly: true },
);

export { handler as GET, handler as POST };
