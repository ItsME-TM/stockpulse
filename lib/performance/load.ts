import { SupabaseClient } from '@supabase/supabase-js';
import { computePerformance, PerformanceResult, TransactionRow } from './returns';

const ASPI_CODE = 'ASPI';

export interface TransactionView extends TransactionRow {
  id: number;
  symbol: string;
  notes: string | null;
}

export interface PerformanceData {
  transactions: TransactionView[]; // newest first
  tbillRatePct: number | null;
  result: PerformanceResult | null;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Daily closes since the start date, one query per stock so each stays under Supabase's 1000-row limit.
async function loadCloses(client: SupabaseClient, stockIds: number[], startDate: string): Promise<Map<number, [string, number][]>> {
  const closes = new Map<number, [string, number][]>();
  await Promise.all(
    stockIds.map(async (stockId) => {
      const { data } = await client
        .from('price_daily')
        .select('trade_date, close')
        .eq('stock_id', stockId)
        .gte('trade_date', startDate)
        .order('trade_date', { ascending: true })
        .limit(1000);
      closes.set(
        stockId,
        (data ?? []).map((row) => [row.trade_date as string, Number(row.close)]),
      );
    }),
  );
  return closes;
}

// The ASPI from the last close before the start (the base) onwards.
async function loadAspi(client: SupabaseClient, startDate: string): Promise<[string, number][]> {
  const [{ data: base }, { data: since }] = await Promise.all([
    client.from('index_daily').select('trade_date, value').eq('index_code', ASPI_CODE).lte('trade_date', startDate).order('trade_date', { ascending: false }).limit(1),
    client.from('index_daily').select('trade_date, value').eq('index_code', ASPI_CODE).gt('trade_date', startDate).order('trade_date', { ascending: true }).limit(1000),
  ]);
  return [...(base ?? []), ...(since ?? [])].map((row) => [row.trade_date as string, Number(row.value)]);
}

// One user's trades and everything needed to compare them with the ASPI and T-bills.
// Website: the user's own client, RLS limits the rows. Telegram bot: the service client, so pass userId.
export async function loadPerformance(client: SupabaseClient, userId?: string): Promise<PerformanceData> {
  let transactionsQuery = client
    .from('transactions')
    .select('id, stock_id, trade_date, kind, quantity, price, fees, amount, notes, stocks(symbol)')
    .order('trade_date', { ascending: false })
    .order('id', { ascending: false });
  let settingsQuery = client.from('user_settings').select('tbill_rate_pct');
  if (userId) {
    transactionsQuery = transactionsQuery.eq('user_id', userId);
    settingsQuery = settingsQuery.eq('user_id', userId);
  }
  const [{ data: rows }, { data: settings }] = await Promise.all([transactionsQuery, settingsQuery.maybeSingle()]);

  const transactions: TransactionView[] = (rows ?? []).map((row: any) => {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    return {
      id: row.id,
      symbol: stock?.symbol ?? '?',
      stockId: row.stock_id,
      tradeDate: row.trade_date,
      kind: row.kind,
      quantity: numberOrNull(row.quantity),
      price: numberOrNull(row.price),
      fees: numberOrNull(row.fees) ?? 0,
      amount: numberOrNull(row.amount),
      notes: row.notes,
    };
  });
  const tbillRatePct = numberOrNull(settings?.tbill_rate_pct);
  if (transactions.length === 0) return { transactions, tbillRatePct, result: null };

  const startDate = transactions[transactions.length - 1].tradeDate;
  const stockIds = Array.from(new Set(transactions.map((row) => row.stockId)));
  const [closes, aspi] = await Promise.all([loadCloses(client, stockIds, startDate), loadAspi(client, startDate)]);
  const tradingDates = aspi.map(([date]) => date);

  const result = computePerformance({ transactions, closes, aspi, tradingDates, tbillRatePct });
  return { transactions, tbillRatePct, result };
}
