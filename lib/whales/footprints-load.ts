// Loads whale footprints for the newest scan day: the scanner's price/volume flags, the stakes of the investors you follow,
// and the company connections. Works with the signed-in user's client (Activity page) or the service client + userId (digest).
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { NO_NEWS_REASON } from '@/lib/activity/risk';
import { ACTIVITY_LABELS } from '@/lib/notify/activity';
import { loadConnectionInputs } from '@/lib/connections/load';
import { loadWhaleHoldings, loadWhales } from './load';
import { findWhaleFootprints, Footprint, FootprintSignal, WhaleStake } from './footprints';

const PRICE_SIGNAL_TYPES = Object.keys(ACTIVITY_LABELS); // volume_spike, accumulation, large_trades, breakout
const LOOKBACK_DAYS = 7; // finds the newest scan day across weekends and holidays

function firstOf<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function loadNewestSignals(client: SupabaseClient): Promise<FootprintSignal[]> {
  const { data } = await client
    .from('activity_signals')
    .select('stock_id, trade_date, signal_type, details, stocks(symbol)')
    .in('signal_type', PRICE_SIGNAL_TYPES)
    .gte('trade_date', addDays(todaySLT(), -LOOKBACK_DAYS))
    .order('trade_date', { ascending: false });
  const rows = (data ?? []) as any[];
  if (rows.length === 0) return [];
  const newestDate = rows[0].trade_date;
  return rows
    .filter((row) => row.trade_date === newestDate)
    .map((row) => {
      const riskReasons: unknown = row.details?.risk_reasons;
      return {
        stockId: Number(row.stock_id),
        symbol: firstOf<{ symbol: string }>(row.stocks)?.symbol ?? '?',
        label: ACTIVITY_LABELS[row.signal_type] ?? row.signal_type,
        noNews: Array.isArray(riskReasons) && riskReasons.includes(NO_NEWS_REASON),
      };
    });
}

async function loadStakes(client: SupabaseClient, userId?: string): Promise<WhaleStake[]> {
  const whales = await loadWhales(client, userId);
  if (whales.length === 0) return [];
  const withHoldings = await loadWhaleHoldings(client, whales);
  return withHoldings.flatMap((whale) =>
    whale.holdings
      .filter((holding) => holding.inLatestList)
      .map((holding) => ({ whaleName: whale.name, stockId: holding.stockId, symbol: holding.symbol, pct: holding.pct, asOf: holding.asOf })),
  );
}

export async function loadWhaleFootprints(client: SupabaseClient, userId?: string): Promise<Footprint[]> {
  const [signals, stakes] = await Promise.all([loadNewestSignals(client), loadStakes(client, userId)]);
  if (signals.length === 0 || stakes.length === 0) return [];
  return findWhaleFootprints(signals, stakes, await loadConnectionInputs());
}
