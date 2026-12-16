// Job: world prices (oil, gas, gold ...) -> commodity_prices, big moves -> market_events, latest T-bill yield -> user_settings.
// ?backfill=1 : fetch two years for every price. A price with less than a year saved gets two years automatically.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, todaySLT } from '@/lib/dates';
import { fetchDailyCloses } from '@/lib/sources/yahoo';
import { COMMODITIES, RETIRED_COMMODITY_CODES } from '@/lib/commodities/catalogue';
import { loadCommodityTrends } from '@/lib/commodities/load';
import { trendSentence } from '@/lib/commodities/trend';
import { DAILY_RANGE, historyRange } from '@/lib/commodities/history';
import { refreshTbillRate } from '@/lib/macro/tbill';

export const maxDuration = 60;

const EVENT_REPEAT_DAYS = 7;
const RETIRED_FACTOR_KEYS = ['coal_price']; // price events of retired prices (see RETIRED_COMMODITY_CODES)

// Deletes the saved prices and price events of prices that were dropped from the app. Never fails the job.
async function removeRetiredPrices(): Promise<string> {
  const db = getServiceClient();
  const prices = await db.from('commodity_prices').delete({ count: 'exact' }).in('code', RETIRED_COMMODITY_CODES);
  const events = await db.from('market_events').delete({ count: 'exact' }).in('factor_key', RETIRED_FACTOR_KEYS);
  if (prices.error || events.error) return `removing retired prices failed: ${(prices.error ?? events.error)?.message}`;
  const removed = (prices.count ?? 0) + (events.count ?? 0);
  return removed > 0 ? `removed ${prices.count ?? 0} retired price row(s) and ${events.count ?? 0} event(s)` : '';
} // a big move that lasts for weeks becomes one economy event per week, not one a day

// World prices (oil, LP gas, gold ...) -> commodity_prices, then big 20-day moves -> market_events (source 'price'),
// so stock analysis and the Telegram digest see them like any other economy event.
// Not trading-day-only: world markets trade on Sri Lankan holidays.
const handler = createJobRoute('commodities', async (request) => {
  const db = getServiceClient();
  const today = todaySLT();
  const forceBackfill = request.nextUrl.searchParams.get('backfill') === '1';
  const failed: string[] = [];
  const backfilled: string[] = [];
  let saved = 0;

  for (const commodity of COMMODITIES) {
    try {
      const { data: first } = await db.from('commodity_prices').select('trade_date').eq('code', commodity.code).order('trade_date').limit(1);
      const range = historyRange((first?.[0]?.trade_date as string | undefined) ?? null, today, forceBackfill);
      const closes = await fetchDailyCloses(commodity.yahooSymbol, range);
      if (closes.length === 0) {
        failed.push(`${commodity.code} (no prices returned)`);
        continue;
      }
      const rows = closes.map((point) => ({ code: commodity.code, trade_date: point.date, close: point.close * commodity.priceScale }));
      const { error } = await db.from('commodity_prices').upsert(rows);
      throwIfWriteFailed(error, `Saving ${commodity.code} prices`);
      saved += rows.length;
      if (range !== DAILY_RANGE) backfilled.push(commodity.code);
    } catch (error) {
      // One bad symbol should not stop the others; the next run retries it.
      failed.push(`${commodity.code} (${error instanceof Error ? error.message : 'failed'})`);
      console.error('commodities', commodity.code, error);
    }
  }

  const retiredNote = await removeRetiredPrices();
  const eventsAdded = await saveBigMoves();
  // The weekly T-bill auction yield, so the "beat the T-bill" numbers never use a stale rate. Never fails the job.
  const tbillNote = await refreshTbillRate(db).catch((error) => `T-bill rate failed: ${error instanceof Error ? error.message : 'unknown'}`);
  const note = [
    `${eventsAdded} economy event(s) added`,
    tbillNote,
    retiredNote,
    backfilled.length > 0 ? `2 years loaded: ${backfilled.join(', ')}` : '',
    failed.length > 0 ? `failed: ${failed.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  // A price that failed is logged as a warning, so the health check (Telegram digest, /health, Admin) shows it.
  const warning = failed.length > 0 ? `world prices failed: ${failed.join(', ')}` : undefined;
  return { processed: saved, note, warning };
});

async function saveBigMoves(): Promise<number> {
  const db = getServiceClient();
  const today = todaySLT();
  const trends = await loadCommodityTrends(db);
  const { data: recent } = await db
    .from('market_events')
    .select('factor_key, direction')
    .eq('source', 'price')
    .gte('event_date', addDays(today, -EVENT_REPEAT_DAYS));
  const alreadySaved = new Set((recent ?? []).map((row) => `${row.factor_key}:${row.direction}`));

  const rows = [];
  for (const trend of trends) {
    const factorKey = trend.commodity.factorKey;
    if (!factorKey || trend.direction === 0) continue;
    const key = `${factorKey}:${trend.direction}`;
    if (alreadySaved.has(key)) continue;
    alreadySaved.add(key); // wheat and sugar share a factor: one event is enough
    rows.push({ event_date: today, factor_key: factorKey, direction: trend.direction, title: trendSentence(trend), source: 'price' });
  }
  if (rows.length === 0) return 0;

  const { error } = await db.from('market_events').upsert(rows, { onConflict: 'event_date,factor_key,direction', ignoreDuplicates: true });
  throwIfWriteFailed(error, 'Saving price events');
  return rows.length;
}

export { handler as GET, handler as POST };
