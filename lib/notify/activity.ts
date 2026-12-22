// Unusual trading activity rows in digest form. Shared by the Telegram digest job and the /activity bot command.
// Also remembers which rows a digest has already covered, so the next one shows only what is new.
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays } from '@/lib/dates';
import { DigestActivity } from './digest';

export const ACTIVITY_LABELS: Record<string, string> = {
  volume_spike: 'Volume spike',
  accumulation: 'Steady buying pattern',
  large_trades: 'Unusually large trades',
  breakout: 'Price breakout',
};

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function loadActivity(since: string, trackedIds: Set<number>): Promise<DigestActivity[]> {
  const db = getServiceClient();
  const { data } = await db
    .from('activity_signals')
    .select('stock_id, trade_date, signal_type, severity, risk_level, value, details, stocks(symbol, name)')
    .gte('trade_date', since)
    .order('trade_date', { ascending: false });

  // Keep the newest row per stock and signal type (a 4-day morning window can hold several days).
  const seen = new Set<string>();
  const items: DigestActivity[] = [];
  for (const row of (data ?? []) as any[]) {
    const key = `${row.stock_id}|${row.signal_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    const details = row.details ?? {};
    items.push({
      key: `activity:${row.stock_id}:${row.signal_type}:${row.trade_date}`,
      type: row.signal_type,
      tradeDate: row.trade_date,
      symbol: shortSymbol(stock?.symbol ?? '?'),
      name: stock?.name ?? '',
      label: details.label ?? ACTIVITY_LABELS[row.signal_type] ?? row.signal_type,
      reason: details.reason ?? '',
      severity: row.severity,
      value: numberOrNull(row.value),
      priceMove5dPct: numberOrNull(details.price_change_5d_pct),
      riskLevel: row.risk_level,
      riskReasons: Array.isArray(details.risk_reasons) ? details.risk_reasons : [],
      isTracked: trackedIds.has(row.stock_id),
    });
  }
  // High severity first; the sort is stable, so newest stays first inside each group.
  return items.sort((a, b) => Number(b.severity === 'high') - Number(a.severity === 'high'));
}

const SENT_LOOKBACK_DAYS = 5; // a day more than the longest activity window (the morning digest's 4 days)

// Leaves out rows an earlier digest already covered. If that cannot be read, everything is shown: a repeat beats a gap.
export async function onlyUnsentActivity(items: DigestActivity[], today: string): Promise<DigestActivity[]> {
  if (items.length === 0) return items;
  const { data, error } = await getServiceClient()
    .from('alerts_sent')
    .select('alert_key')
    .like('alert_key', 'activity:%')
    .gte('sent_on', addDays(today, -SENT_LOOKBACK_DAYS));
  if (error) {
    console.error('digest sent activity', error);
    return items;
  }
  const sent = new Set((data ?? []).map((row) => row.alert_key as string));
  return items.filter((item) => !sent.has(item.key));
}

// Call after a successful send. Covers rows the digest counted but did not list, so they do not turn up a day late.
export async function markActivitySent(items: DigestActivity[], today: string): Promise<void> {
  if (items.length === 0) return;
  const rows = items.map((item) => ({ alert_key: item.key, sent_on: today, message: `${item.symbol}: ${item.label}` }));
  const { error } = await getServiceClient().from('alerts_sent').upsert(rows);
  throwIfWriteFailed(error, 'Saving sent activity');
}
