// Reads what the desktop wallpaper shows. While the CSE is open it uses live prices; otherwise the last two closes on file.
import { unstable_cache } from 'next/cache';
import { addDays, isWeekend, minutesOfDaySLT, todaySLT } from '@/lib/dates';
import { isTradingTime } from '@/lib/alerts/intraday';
import { loadCommodityTrends } from '@/lib/commodities/load';
import { MARKET_DATA_TAG } from '@/lib/db/cache';
import { loadPriceDates } from '@/lib/db/latest';
import { resolveOwner } from '@/lib/db/owner';
import { getServiceClient } from '@/lib/db/server';
import { fetchIndices, fetchTradeSummary } from '@/lib/sources/cse';
import { buildWallpaperFeed, Quote } from './feed';

// However often the wallpaper (or anyone holding its key) asks, the CSE and the database are read at most this often.
const CACHE_SECONDS = 60;
const INDEX_CALENDAR_DAYS = 60; // covers the 30 trading days shown
const ASPI = 'ASPI';

interface StockRow {
  id: number;
  symbol: string;
  sector: string | null;
}

interface Prices {
  quotes: Quote[];
  priceOf: Map<number, number>;
  live: boolean;
}

async function livePrices(stocks: StockRow[], today: string): Promise<Prices | null> {
  try {
    const trades = await fetchTradeSummary();
    const stockBySymbol = new Map(stocks.map((stock) => [stock.symbol, stock]));
    const quotes: Quote[] = [];
    const priceOf = new Map<number, number>();
    for (const trade of trades) {
      const stock = stockBySymbol.get(trade.symbol);
      if (!stock || trade.close === null) continue;
      priceOf.set(stock.id, trade.close);
      if (trade.changePct !== null && trade.tradeDate === today) quotes.push({ symbol: stock.symbol, sector: stock.sector, changePct: trade.changePct });
    }
    return quotes.length > 0 ? { quotes, priceOf, live: true } : null; // a holiday, or nothing has traded yet
  } catch {
    return null; // the CSE site is down: show the last closes
  }
}

async function closingPrices(stocks: StockRow[]): Promise<Prices> {
  const { latest, previous } = await loadPriceDates();
  const quotes: Quote[] = [];
  const priceOf = new Map<number, number>();
  if (!latest || !previous) return { quotes, priceOf, live: false };
  const db = getServiceClient();
  // One query a day, so neither reaches Supabase's 1000-row limit.
  const closes = (day: string) => db.from('price_daily').select('stock_id, close').eq('trade_date', day).not('close', 'is', null);
  const [{ data: now }, { data: before }] = await Promise.all([closes(latest), closes(previous)]);
  const earlier = new Map((before ?? []).map((row) => [row.stock_id as number, Number(row.close)]));
  for (const row of now ?? []) priceOf.set(row.stock_id, Number(row.close));
  for (const stock of stocks) {
    const close = priceOf.get(stock.id);
    const base = earlier.get(stock.id);
    if (close !== undefined && base) quotes.push({ symbol: stock.symbol, sector: stock.sector, changePct: (close / base - 1) * 100 });
  }
  return { quotes, priceOf, live: false };
}

async function readFeed() {
  const db = getServiceClient();
  const today = todaySLT();
  const [owner, { data: stockRows, error }] = await Promise.all([resolveOwner(db), db.from('stocks').select('id, symbol, sector').eq('is_active', true)]);
  if (error) throw new Error(`stocks: ${error.message}`); // never cache an empty feed because the database hiccuped
  const stocks = (stockRows ?? []) as StockRow[];

  const marketOpen = !isWeekend(today) && isTradingTime(minutesOfDaySLT());
  const prices = (marketOpen ? await livePrices(stocks, today) : null) ?? (await closingPrices(stocks));

  const [{ data: holdings }, { data: indexRows }, liveIndex, trends, { data: brief }, { data: flow }] = await Promise.all([
    owner ? db.from('holdings').select('stock_id, quantity').eq('user_id', owner) : Promise.resolve({ data: [] as { stock_id: number; quantity: number }[] }),
    db.from('index_daily').select('trade_date, value, change_pct').eq('index_code', ASPI).gte('trade_date', addDays(today, -INDEX_CALENDAR_DAYS)).order('trade_date'),
    prices.live ? fetchIndices().then((points) => points.find((point) => point.indexCode === ASPI) ?? null).catch(() => null) : Promise.resolve(null),
    loadCommodityTrends(db),
    db.from('market_brief').select('mood').order('brief_date', { ascending: false }).limit(1).maybeSingle(),
    db.from('market_daily').select('foreign_net').not('foreign_net', 'is', null).order('trade_date', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const heldIds = (holdings ?? []).map((row) => row.stock_id as number);
  const { data: analyses } = heldIds.length
    ? await db.from('stock_analysis').select('stock_id, signal').in('stock_id', heldIds).gte('analysis_date', addDays(today, -14)).order('analysis_date', { ascending: false })
    : { data: [] as { stock_id: number; signal: string }[] };
  const signalOf = new Map<number, string>();
  for (const row of analyses ?? []) if (!signalOf.has(row.stock_id)) signalOf.set(row.stock_id, row.signal);
  const symbolOf = new Map(stocks.map((stock) => [stock.id, stock.symbol]));

  const lastDay = (indexRows ?? []).at(-1);
  const history = (indexRows ?? []).filter((row) => row.trade_date !== liveIndex?.tradeDate).map((row) => Number(row.value));
  if (liveIndex) history.push(liveIndex.value);

  return buildWallpaperFeed({
    asOf: new Date().toISOString(),
    live: prices.live,
    index: liveIndex ?? (lastDay ? { value: Number(lastDay.value), changePct: lastDay.change_pct === null ? null : Number(lastDay.change_pct) } : null),
    indexHistory: history,
    quotes: prices.quotes,
    mine: (holdings ?? []).flatMap((row) => {
      const symbol = symbolOf.get(row.stock_id);
      return symbol ? [{ symbol, signal: signalOf.get(row.stock_id) ?? null, weight: Number(row.quantity) * (prices.priceOf.get(row.stock_id) ?? 0) }] : [];
    }),
    trends,
    mood: brief?.mood ?? null,
    foreignNet: flow ? Number(flow.foreign_net) : null,
  });
}

export const loadWallpaperFeed = unstable_cache(readFeed, ['wallpaper-feed'], { revalidate: CACHE_SECONDS, tags: [MARKET_DATA_TAG] });
