// The newest two trading days that have closing prices: shown in the footer of every page ("Prices as of") and
// used by the Market page's top movers. The same for everyone, so it is cached until the market-data job clears it.
import { unstable_cache } from 'next/cache';
import { getServiceClient } from './server';
import { MARKET_CACHE_SECONDS, MARKET_DATA_TAG } from './cache';

export interface PriceDates {
  latest: string | null;
  previous: string | null;
}

async function readPriceDates(): Promise<PriceDates> {
  const db = getServiceClient();
  const { data: newest } = await db.from('price_daily').select('trade_date').order('trade_date', { ascending: false }).limit(1).maybeSingle();
  const latest = newest?.trade_date ?? null;
  if (!latest) return { latest: null, previous: null };
  const { data: before } = await db.from('price_daily').select('trade_date').lt('trade_date', latest).order('trade_date', { ascending: false }).limit(1).maybeSingle();
  return { latest, previous: before?.trade_date ?? null };
}

export const loadPriceDates = unstable_cache(readPriceDates, ['price-dates'], {
  revalidate: MARKET_CACHE_SECONDS,
  tags: [MARKET_DATA_TAG],
});
