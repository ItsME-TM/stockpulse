// Unusual trading activity rows in digest form. Shared by the Telegram digest job and the /activity bot command.
import { getServiceClient } from '@/lib/db/server';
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

export async function loadActivity(since: string, trackedIds: Set<number>): Promise<DigestActivity[]> {
  const db = getServiceClient();
  const { data } = await db
    .from('activity_signals')
    .select('stock_id, trade_date, signal_type, severity, risk_level, details, stocks(symbol, name)')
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
      symbol: shortSymbol(stock?.symbol ?? '?'),
      name: stock?.name ?? '',
      label: details.label ?? ACTIVITY_LABELS[row.signal_type] ?? row.signal_type,
      reason: details.reason ?? '',
      severity: row.severity,
      riskLevel: row.risk_level,
      riskReasons: Array.isArray(details.risk_reasons) ? details.risk_reasons : [],
      isTracked: trackedIds.has(row.stock_id),
    });
  }
  // High severity first; the sort is stable, so newest stays first inside each group.
  return items.sort((a, b) => Number(b.severity === 'high') - Number(a.severity === 'high'));
}
