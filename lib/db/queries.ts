import { SupabaseClient } from '@supabase/supabase-js';

// Shared read queries for the UI. They run with the signed-in user's client, so RLS applies.

export interface AnalysisRow {
  stock_id: number;
  analysis_date: string;
  signal: string;
  confidence: number | null;
  final_score: number | null;
  outlook: string | null;
  news_summary: string | null;
}

// Latest analysis plus the one before it (to show "changed since yesterday") per stock.
export async function getLatestAnalyses(client: SupabaseClient, stockIds: number[]) {
  const latest = new Map<number, AnalysisRow>();
  const previous = new Map<number, AnalysisRow>();
  if (stockIds.length === 0) return { latest, previous };

  const { data } = await client
    .from('stock_analysis')
    .select('stock_id, analysis_date, signal, confidence, final_score, outlook, news_summary')
    .in('stock_id', stockIds)
    .order('analysis_date', { ascending: false })
    .limit(stockIds.length * 3);

  for (const row of (data ?? []) as AnalysisRow[]) {
    if (!latest.has(row.stock_id)) latest.set(row.stock_id, row);
    else if (!previous.has(row.stock_id)) previous.set(row.stock_id, row);
  }
  return { latest, previous };
}

// Newest close per stock. One call to the latest_closes function (migration 0017); before that migration exists it
// falls back to one request per stock, which is slow for long lists.
export async function getLastCloses(client: SupabaseClient, stockIds: number[]) {
  const closes = new Map<number, { close: number; trade_date: string }>();
  if (stockIds.length === 0) return closes;
  const { data, error } = await client.rpc('latest_closes', { p_stock_ids: stockIds });
  if (!error) {
    for (const row of (data ?? []) as { stock_id: number; close: number | string; trade_date: string }[]) {
      closes.set(Number(row.stock_id), { close: Number(row.close), trade_date: row.trade_date });
    }
    return closes;
  }
  return getLastClosesOneByOne(client, stockIds);
}

async function getLastClosesOneByOne(client: SupabaseClient, stockIds: number[]) {
  const closes = new Map<number, { close: number; trade_date: string }>();
  await Promise.all(
    stockIds.map(async (stockId) => {
      const { data } = await client
        .from('price_daily')
        .select('close, trade_date')
        .eq('stock_id', stockId)
        .order('trade_date', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) closes.set(stockId, { close: Number(data.close), trade_date: data.trade_date });
    }),
  );
  return closes;
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '-';
  return Number(value).toLocaleString('en-LK', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Large rupee amounts in short form: "Rs 1.5 bn", "Rs 12.3 mn", "Rs 85,000".
export function formatRupeesShort(value: number): string {
  const sign = value < 0 ? '-' : '';
  const size = Math.abs(value);
  if (size >= 1e9) return `${sign}Rs ${formatNumber(size / 1e9, 1)} bn`;
  if (size >= 1e6) return `${sign}Rs ${formatNumber(size / 1e6, 1)} mn`;
  return `${sign}Rs ${formatNumber(size, 0)}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '-';
  const sign = Number(value) > 0 ? '+' : '';
  return `${sign}${formatNumber(value, 2)}%`;
}
