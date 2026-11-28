// Job: daily closing prices, indices and market totals from CSE -> price_daily, index_daily, market_daily.
import { createJobRoute } from '@/lib/jobs/runner';
import { clearCache, HOLDERS_TAG, MARKET_DATA_TAG } from '@/lib/db/cache';
import { CseDirector } from '@/lib/connections/directors';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStockIds } from '@/lib/db/tracked';
import { refreshIndicators } from '@/lib/indicators/store';
import { addDays, todaySLT } from '@/lib/dates';
import { throwIfWriteFailed } from '@/lib/db/write';
import { Deadline } from '@/lib/jobs/deadline';
import { fetchAllSecurities, fetchCompanyBasics, fetchIndices, fetchMarketDays, fetchPriceHistory, fetchTradeSummary } from '@/lib/sources/cse';
import { flowSentence, FLOW_WINDOW_DAYS, summariseFlows } from '@/lib/market/flows';

export const maxDuration = 60;

const BACKFILL_STOCKS_PER_CALL = 5;
const BACKFILL_ALL_STOCKS_PER_CALL = 12; // ?backfill=all: one CSE call + one upsert each
const TIME_FOR_ONE_HISTORY_MS = 6_000;
const BACKFILL_PERIOD_ONE_YEAR = 5;
const SECTORS_PER_CALL = 25; // one CSE call each, about 1s apart, so this stays well inside 60s
const PROFILE_REFRESH_DAYS = 30; // boards change slowly; each stock's profile is read again after this

// ?backfill=1 : sync the stock master list, then load 1 year of history for tracked stocks
//               (a few stocks per call; returns remaining so the scheduler calls it again).
// ?backfill=all: 1 year of history for every active stock (for the backtester), tracked stocks first.
// ?sectors=1  : sector, board, business summary and directors from the CSE company profile (tracked first; 30-day refresh).
// default     : store today's end-of-day prices, market caps and index levels, then recompute indicators.
const handler = createJobRoute(
  'market-data',
  async (request) => {
    const db = getServiceClient();
    const trackedIds = await getTrackedStockIds();

    if (request.nextUrl.searchParams.get('backfill') === '1') {
      return runBackfill(trackedIds);
    }
    if (request.nextUrl.searchParams.get('backfill') === 'all') {
      return runFullBackfill(trackedIds);
    }
    if (request.nextUrl.searchParams.get('sectors') === '1') {
      return runSectorSync(trackedIds);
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

    // Market cap is in the same CSE reply, so keeping it fresh costs nothing (used by the activity risk score).
    const capRows = trades
      .filter((trade) => trade.marketCap !== null && idBySymbol.has(trade.symbol))
      .map((trade) => ({ id: idBySymbol.get(trade.symbol), symbol: trade.symbol, name: trade.name, market_cap: trade.marketCap }));
    if (capRows.length > 0) {
      const { error: capError } = await db.from('stocks').upsert(capRows);
      throwIfWriteFailed(capError, 'Saving market caps');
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

    const flowNote = await saveMarketDays();
    const indicatorCount = await refreshIndicators(trackedIds);
    clearCache(MARKET_DATA_TAG);
    return { processed: priceRows.length, note: `${indices.length} indices, ${indicatorCount} indicator rows; ${flowNote}` };
  },
  { tradingDayOnly: true },
);

const FLOW_EVENT_REPEAT_DAYS = 7; // a run of foreign selling that lasts weeks becomes one economy event per week
const FLOW_HISTORY_ROWS = 30;

// Whole-market foreign buying/selling and market ratios -> market_daily. A steady 10-day run of foreign buying or
// selling also becomes an economy event (factor foreign_flows), so stock analysis and the digest pick it up.
// Never fails the price job: the market summary is extra information.
async function saveMarketDays(): Promise<string> {
  const db = getServiceClient();
  try {
    const days = await fetchMarketDays();
    if (days.length === 0) return 'no market summary';
    const { error } = await db.from('market_daily').upsert(
      days.map((day) => ({
        trade_date: day.tradeDate,
        turnover: day.turnover,
        foreign_purchase: day.foreignPurchase,
        foreign_sales: day.foreignSales,
        foreign_net: day.foreignPurchase !== null && day.foreignSales !== null ? day.foreignPurchase - day.foreignSales : null,
        market_per: day.marketPer,
        market_pbv: day.marketPbv,
        market_dy: day.marketDy,
      })),
    );
    throwIfWriteFailed(error, 'Saving market summary');

    const { data: history } = await db.from('market_daily').select('trade_date, foreign_net').order('trade_date', { ascending: false }).limit(FLOW_HISTORY_ROWS);
    const flowDays = (history ?? [])
      .filter((row) => row.foreign_net !== null)
      .map((row) => ({ date: row.trade_date as string, net: Number(row.foreign_net) }))
      .reverse();
    const summary = summariseFlows(flowDays);
    if (summary.direction === 0) return `foreign flow mixed (${summary.days}/${FLOW_WINDOW_DAYS} days of history)`;

    const today = todaySLT();
    const { data: recent } = await db
      .from('market_events')
      .select('id')
      .eq('factor_key', 'foreign_flows')
      .eq('direction', summary.direction)
      .gte('event_date', addDays(today, -FLOW_EVENT_REPEAT_DAYS))
      .limit(1);
    if ((recent ?? []).length > 0) return 'foreign flow event already saved this week';
    const { error: eventError } = await db
      .from('market_events')
      .upsert({ event_date: today, factor_key: 'foreign_flows', direction: summary.direction, title: flowSentence(summary), source: 'flow' }, { onConflict: 'event_date,factor_key,direction', ignoreDuplicates: true });
    throwIfWriteFailed(eventError, 'Saving foreign flow event');
    return 'foreign flow event saved';
  } catch (error) {
    console.error('market summary', error);
    return 'market summary failed';
  }
}

async function saveHistory(stockId: number): Promise<void> {
  const db = getServiceClient();
  const history = await fetchPriceHistory(stockId, BACKFILL_PERIOD_ONE_YEAR);
  if (history.length > 0) {
    const { error } = await db.from('price_daily').upsert(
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
    throwIfWriteFailed(error, 'Saving price history');
  }
  // Marked even when CSE has less than a year (new listings), so it isn't asked again every call.
  const { error: markError } = await db.from('stocks').update({ history_loaded_on: todaySLT() }).eq('id', stockId);
  throwIfWriteFailed(markError, 'Marking history loaded');
}

// Every active stock's 1-year history, a dozen per call; `remaining` tells the caller to call again.
async function runFullBackfill(trackedIds: number[]) {
  const db = getServiceClient();
  const deadline = new Deadline();
  const { data: stocks } = await db.from('stocks').select('id').eq('is_active', true).is('history_loaded_on', null);
  const tracked = new Set(trackedIds);
  const needing = (stocks ?? []).map((stock) => Number(stock.id)).sort((a, b) => Number(tracked.has(b)) - Number(tracked.has(a)));

  const done: number[] = [];
  for (const stockId of needing.slice(0, BACKFILL_ALL_STOCKS_PER_CALL)) {
    if (!deadline.hasTimeFor(TIME_FOR_ONE_HISTORY_MS)) break;
    await saveHistory(stockId);
    done.push(stockId);
  }
  await refreshIndicators(done);
  if (done.length > 0) clearCache(MARKET_DATA_TAG);
  return { processed: done.length, remaining: Math.max(0, needing.length - done.length), note: 'full 1-year price history (backtester)' };
}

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
  for (const stockId of batch) await saveHistory(stockId);
  await refreshIndicators(batch);
  return { processed: batch.length, remaining: Math.max(0, needing.length - batch.length), note: `${securities.length} securities synced` };
}

// Stocks whose profile is due: no sector/board yet, or the board (directors) not read for PROFILE_REFRESH_DAYS.
// Before migration 0018 (no profile_checked_on column) only missing sectors are filled, as before.
async function stocksNeedingProfile(): Promise<{ stocks: { id: number; symbol: string }[]; hasProfileColumns: boolean }> {
  const db = getServiceClient();
  const due = addDays(todaySLT(), -PROFILE_REFRESH_DAYS);
  const { data, error } = await db
    .from('stocks')
    .select('id, symbol')
    .or(`sector.is.null,board.is.null,profile_checked_on.is.null,profile_checked_on.lt.${due}`)
    .eq('is_active', true);
  if (!error) return { stocks: data ?? [], hasProfileColumns: true };
  const { data: missing } = await db.from('stocks').select('id, symbol').or('sector.is.null,board.is.null').eq('is_active', true);
  return { stocks: missing ?? [], hasProfileColumns: false };
}

// The board as CSE lists it now: the old list is replaced. Returns false when the table is missing (before 0018).
async function saveDirectors(stockId: number, directors: CseDirector[]): Promise<boolean> {
  const db = getServiceClient();
  const { error: deleteError } = await db.from('company_directors').delete().eq('stock_id', stockId);
  if (deleteError) return false;
  if (directors.length === 0) return true;
  const rows = directors.map((director) => ({
    stock_id: stockId,
    director_key: director.key,
    name: director.name,
    role: director.role,
    cse_director_id: director.cseId,
    updated_on: todaySLT(),
  }));
  const { error } = await db.from('company_directors').insert(rows);
  return !error;
}

// ?sectors=1: sector, board, what the company does and its directors, from the CSE company profile.
// Tracked stocks first; every stock's board is read again every PROFILE_REFRESH_DAYS days (for the Connections map).
async function runSectorSync(trackedIds: number[]) {
  const db = getServiceClient();
  const { stocks, hasProfileColumns } = await stocksNeedingProfile();
  const tracked = new Set(trackedIds);
  const ordered = [...stocks].sort((a, b) => Number(tracked.has(b.id)) - Number(tracked.has(a.id)));

  const batch = ordered.slice(0, SECTORS_PER_CALL);
  let filled = 0;
  let boards = 0;
  for (const stock of batch) {
    let basics;
    try {
      basics = await fetchCompanyBasics(stock.symbol);
    } catch {
      continue; // CSE failed: leave it so a later run tries again
    }
    // "Unknown" stops a stock with no sector/board on CSE from being retried forever.
    const update: Record<string, string | null> = { sector: basics.sector ?? 'Unknown', board: basics.board ?? 'Unknown' };
    if (hasProfileColumns) {
      update.business_summary = basics.businessSummary;
      update.profile_checked_on = todaySLT();
    }
    const { error } = await db.from('stocks').update(update).eq('id', stock.id);
    throwIfWriteFailed(error, 'Saving sector');
    if (basics.sector) filled += 1;
    if (hasProfileColumns && (await saveDirectors(stock.id, basics.directors))) boards += 1;
  }
  if (boards > 0) clearCache(HOLDERS_TAG); // the Connections map reads the boards
  const boardsNote = hasProfileColumns ? `; ${boards} boards saved` : '; run migration 0018 to save boards';
  return { processed: batch.length, remaining: Math.max(0, ordered.length - batch.length), note: `${filled} sectors found${boardsNote}` };
}

export { handler as GET, handler as POST };
