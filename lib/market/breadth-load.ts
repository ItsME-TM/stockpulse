// Reads what market breadth needs (every stock's adjusted closes, whole-market turnover, the ASPI) and works it out.
// The same for everyone, so the small result is cached until the market-data job (or a new share action) clears it;
// the 3 MB of prices behind it are not.
import { unstable_cache } from 'next/cache';
import { addDays, todaySLT } from '@/lib/dates';
import { getServiceClient } from '@/lib/db/server';
import { ANALYSIS_CACHE_SECONDS, MARKET_DATA_TAG } from '@/lib/db/cache';
import { loadAspi } from '@/lib/performance/load';
import { loadAdjustedSeries } from './series-load';
import { marketBreadth, MarketBreadth } from './breadth';

const HISTORY_DAYS = 400; // enough trading days for the 200-day average and the 52-week high
const TURNOVER_DAYS = 45;
const ASPI_DAYS = 200; // covers the breadth chart's 120 trading days

async function readBreadth(): Promise<MarketBreadth | null> {
  const db = getServiceClient();
  const today = todaySLT();
  const [series, { data: marketDays }, aspi] = await Promise.all([
    loadAdjustedSeries(db, addDays(today, -HISTORY_DAYS)),
    db.from('market_daily').select('trade_date, turnover').gte('trade_date', addDays(today, -TURNOVER_DAYS)).not('turnover', 'is', null).order('trade_date'),
    loadAspi(db, addDays(today, -ASPI_DAYS)),
  ]);
  if (series.error) return null;
  return marketBreadth({
    stocks: series.stocks,
    turnover: (marketDays ?? []).map((row) => [row.trade_date as string, Number(row.turnover)]),
    aspi,
  });
}

export const loadBreadth = unstable_cache(readBreadth, ['market-breadth'], {
  revalidate: ANALYSIS_CACHE_SECONDS,
  tags: [MARKET_DATA_TAG],
});
