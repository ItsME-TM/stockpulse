import { SupabaseClient } from '@supabase/supabase-js';
import { throwIfWriteFailed } from '@/lib/db/write';
import { READ_STATUSES } from './store';
import { ResultsFigures } from './results';

// Only reports CSE received recently count as "new results"; older ones read for the first time are backlog.
const FRESH_RESULTS_DAYS = 30;

const COLUMNS =
  'report_id, stock_id, url, period_end, uploaded_at, months, eps_cumulative, eps_cumulative_prior, revenue_cumulative, revenue_cumulative_prior, ' +
  'profit_cumulative, profit_cumulative_prior, stocks(symbol)';

export interface ResultsRow {
  reportId: number;
  stockId: number;
  uploadedAt: string | null;
  figures: ResultsFigures;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toResultsRow(row: any): ResultsRow {
  const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
  return {
    reportId: Number(row.report_id),
    stockId: row.stock_id,
    uploadedAt: row.uploaded_at,
    figures: {
      symbol: stock?.symbol ?? '?',
      periodEnd: row.period_end,
      months: numberOrNull(row.months),
      epsCumulative: numberOrNull(row.eps_cumulative),
      epsCumulativePrior: numberOrNull(row.eps_cumulative_prior),
      revenueCumulative: numberOrNull(row.revenue_cumulative),
      revenueCumulativePrior: numberOrNull(row.revenue_cumulative_prior),
      profitCumulative: numberOrNull(row.profit_cumulative),
      profitCumulativePrior: numberOrNull(row.profit_cumulative_prior),
      url: row.url,
    },
  };
}

// Newly read results for these stocks that were not sent to Telegram yet (service client).
export async function loadUnsentResults(db: SupabaseClient, stockIds: number[]): Promise<ResultsRow[]> {
  if (stockIds.length === 0) return [];
  const freshSince = new Date(Date.now() - FRESH_RESULTS_DAYS * 86_400_000).toISOString();
  const { data, error } = await db
    .from('financial_reports')
    .select(COLUMNS)
    .in('stock_id', stockIds)
    .in('status', READ_STATUSES)
    .is('alerted_at', null)
    .gte('uploaded_at', freshSince)
    .order('uploaded_at', { ascending: false });
  if (error) throw new Error(`Loading new results: ${error.message}`);
  return (data ?? []).map(toResultsRow);
}

export async function markResultsSent(db: SupabaseClient, reportIds: number[]): Promise<void> {
  if (reportIds.length === 0) return;
  const { error } = await db.from('financial_reports').update({ alerted_at: new Date().toISOString() }).in('report_id', reportIds);
  throwIfWriteFailed(error, 'Marking results as sent');
}

// The newest read report per stock (stock page, /results). Works with the user's or the service client.
export async function loadLatestResults(client: SupabaseClient, stockIds: number[]): Promise<ResultsRow[]> {
  if (stockIds.length === 0) return [];
  const { data } = await client
    .from('financial_reports')
    .select(COLUMNS)
    .in('stock_id', stockIds)
    .in('status', READ_STATUSES)
    .order('period_end', { ascending: false })
    .limit(stockIds.length * 8);
  const newest = new Map<number, ResultsRow>();
  for (const row of (data ?? []).map(toResultsRow)) {
    if (!newest.has(row.stockId)) newest.set(row.stockId, row);
  }
  return Array.from(newest.values());
}
