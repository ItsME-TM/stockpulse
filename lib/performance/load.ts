// Loads trades, prices, the ASPI and settings, and builds your performance numbers.
import { SupabaseClient } from '@supabase/supabase-js';
import { todaySLT } from '@/lib/dates';
import { computePerformance, PerformanceResult, TransactionRow } from './returns';
import { buildJournal, JournalEntry, JournalTrade } from './journal';
import { SavedGoal } from './goal';
import { fxForPeriod, realReturns, RealReturns } from './real';

const ASPI_CODE = 'ASPI';

export interface TransactionView extends TransactionRow {
  id: number;
  symbol: string;
  notes: string | null;
  targetPrice: number | null;
  stopPrice: number | null;
  costBasis: number | null;
}

export interface PerformanceData {
  transactions: TransactionView[]; // newest first
  tbillRatePct: number | null;
  goal: SavedGoal | null;
  inflationRatePct: number | null;
  real: RealReturns | null; // after inflation and in US dollars
  result: PerformanceResult | null;
  journal: JournalEntry[];
}

const USD_LKR_CODE = 'usd_lkr';

// Rupees per US dollar from the world prices job, from shortly before the start date.
async function loadUsdLkr(client: SupabaseClient, startDate: string): Promise<[string, number][]> {
  const before = new Date(Date.parse(startDate) - 10 * 86_400_000).toISOString().slice(0, 10);
  const { data } = await client.from('commodity_prices').select('trade_date, close').eq('code', USD_LKR_CODE).gte('trade_date', before).order('trade_date').limit(1000);
  return (data ?? []).map((row) => [row.trade_date as string, Number(row.close)]);
}

const SIGNAL_LOOKBACK_DAYS = 14; // the AI signal just before the first trade still counts

// AI signals per stock since shortly before the first trade, oldest first.
async function loadSignals(client: SupabaseClient, stockIds: number[], startDate: string): Promise<Map<number, [string, string][]>> {
  const since = new Date(Date.parse(startDate) - SIGNAL_LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const { data } = await client
    .from('stock_analysis')
    .select('stock_id, analysis_date, signal')
    .in('stock_id', stockIds)
    .gte('analysis_date', since)
    .order('analysis_date', { ascending: true })
    .limit(1000);
  const signals = new Map<number, [string, string][]>();
  for (const row of data ?? []) {
    const list = signals.get(row.stock_id) ?? [];
    list.push([row.analysis_date, row.signal]);
    signals.set(row.stock_id, list);
  }
  return signals;
}

function journalTrades(transactions: TransactionView[]): JournalTrade[] {
  const trades: JournalTrade[] = [];
  for (const row of transactions) {
    if ((row.kind !== 'buy' && row.kind !== 'sell') || row.price === null) continue;
    trades.push({
      id: row.id,
      symbol: row.symbol,
      stockId: row.stockId,
      tradeDate: row.tradeDate,
      kind: row.kind,
      price: row.price,
      notes: row.notes,
      targetPrice: row.targetPrice,
      stopPrice: row.stopPrice,
    });
  }
  return trades;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function savedGoal(settings: Record<string, unknown> | null): SavedGoal | null {
  const goalRs = numberOrNull(settings?.goal_rs);
  const years = numberOrNull(settings?.goal_years);
  if (goalRs === null || years === null) return null;
  return { goalRs, years, monthlyRs: numberOrNull(settings?.goal_monthly_rs) ?? 0, expectedPct: numberOrNull(settings?.goal_expected_pct) };
}

// Daily closes since the start date, one query per stock so each stays under Supabase's 1000-row limit.
export async function loadCloses(client: SupabaseClient, stockIds: number[], startDate: string): Promise<Map<number, [string, number][]>> {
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
export async function loadAspi(client: SupabaseClient, startDate: string): Promise<[string, number][]> {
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
    .select('id, stock_id, trade_date, kind, quantity, price, fees, amount, notes, target_price, stop_price, cost_basis, stocks(symbol)')
    .order('trade_date', { ascending: false })
    .order('id', { ascending: false });
  let settingsQuery = client.from('user_settings').select('*'); // '*' so a missing newer column (migration not run yet) cannot break the page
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
      targetPrice: numberOrNull(row.target_price),
      stopPrice: numberOrNull(row.stop_price),
      costBasis: numberOrNull(row.cost_basis),
    };
  });
  const tbillRatePct = numberOrNull(settings?.tbill_rate_pct);
  const goal = savedGoal(settings);
  const inflationRatePct = numberOrNull(settings?.inflation_rate_pct);
  if (transactions.length === 0) return { transactions, tbillRatePct, goal, inflationRatePct, real: null, result: null, journal: [] };

  const startDate = transactions[transactions.length - 1].tradeDate;
  const stockIds = Array.from(new Set(transactions.map((row) => row.stockId)));
  const [closes, aspi, signals, usdLkr] = await Promise.all([
    loadCloses(client, stockIds, startDate),
    loadAspi(client, startDate),
    loadSignals(client, stockIds, startDate),
    loadUsdLkr(client, startDate),
  ]);
  const tradingDates = aspi.map(([date]) => date);

  const result = computePerformance({ transactions, closes, aspi, tradingDates, tbillRatePct });
  const journal = buildJournal({ trades: journalTrades(transactions), closes, aspi, signals, today: todaySLT() });
  const real = result ? realReturns(result.portfolioPct, result.days, inflationRatePct, fxForPeriod(usdLkr, result.startDate)) : null;
  return { transactions, tbillRatePct, goal, inflationRatePct, real, result, journal };
}
