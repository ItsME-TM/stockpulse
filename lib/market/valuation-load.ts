// Loads market P/E history and the T-bill rate for the cheap / expensive gauge.
import { SupabaseClient } from '@supabase/supabase-js';
import { marketValuation, MarketValuation } from './valuation';

const HISTORY_ROWS = 1000; // about four years of trading days

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Market P/E history (market_daily) and the user's T-bill rate. Bot and weekly report pass userId (service client).
export async function loadMarketValuation(client: SupabaseClient, userId?: string): Promise<MarketValuation> {
  let settingsQuery = client.from('user_settings').select('tbill_rate_pct');
  if (userId) settingsQuery = settingsQuery.eq('user_id', userId);
  const [{ data: days }, { data: settings }] = await Promise.all([
    client.from('market_daily').select('trade_date, market_per, market_pbv, market_dy').order('trade_date', { ascending: false }).limit(HISTORY_ROWS),
    settingsQuery.maybeSingle(),
  ]);
  return marketValuation(
    (days ?? []).map((row) => ({ date: row.trade_date, pe: numberOrNull(row.market_per), pbv: numberOrNull(row.market_pbv), dividendYieldPct: numberOrNull(row.market_dy) })),
    numberOrNull(settings?.tbill_rate_pct),
  );
}
