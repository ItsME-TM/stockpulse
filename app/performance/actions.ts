'use server';

// Performance form actions: start / restart tracking, record, delete and import trades, goal, T-bill and inflation rates.
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { getLastCloses } from '@/lib/db/queries';
import { todaySLT } from '@/lib/dates';
import { resolveStock } from '@/lib/portfolio/stocks';
import { TradeInput } from '@/lib/performance/holdings';
import { recordTrade as saveTrade, removeTrade } from '@/lib/performance/record';
import { parseTradesCsv, planImport } from '@/lib/portfolio/trades-csv';
import { getServiceClient } from '@/lib/db/server';
import { typicalFees } from '@/lib/telegram/trades';

const PAGE = '/performance';
const TRADE_KINDS = ['buy', 'sell', 'dividend'];

async function requireUser() {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  return { client, user };
}

function backWith(message: string, path: string = PAGE): never {
  revalidatePath(PAGE);
  revalidatePath('/portfolio');
  revalidatePath('/risk');
  if (path !== PAGE) revalidatePath(path);
  redirect(`${path}?message=${encodeURIComponent(message)}`);
}

// Forms outside the Performance page (the stock page's trade form) send you back where you were.
// Only paths inside this app are accepted, never another site.
function returnPath(formData: FormData): string {
  const path = String(formData.get('return_to') ?? '');
  const isInternal = path.startsWith('/') && !path.startsWith('//') && !path.includes('?') && !path.includes('#');
  return isInternal ? path : PAGE;
}

function positiveNumber(formData: FormData, field: string): number | null {
  const value = Number(String(formData.get(field) ?? '').replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}

// Current holdings become 'opening' trades at the latest close: from today, the return is measured from there.
export async function startTracking() {
  const { client, user } = await requireUser();
  const { count } = await client.from('transactions').select('id', { count: 'exact', head: true });
  if ((count ?? 0) > 0) backWith('Tracking has already started.');

  const { data: holdings } = await client.from('holdings').select('stock_id, quantity, avg_cost');
  if (!holdings || holdings.length === 0) backWith('Add your holdings on the Portfolio page first.');

  const closes = await getLastCloses(client, holdings.map((holding) => holding.stock_id));
  const today = todaySLT();
  const rows = holdings.map((holding) => ({
    user_id: user.id,
    stock_id: holding.stock_id,
    trade_date: today,
    kind: 'opening',
    quantity: Number(holding.quantity),
    price: closes.get(holding.stock_id)?.close ?? Number(holding.avg_cost), // no price yet: the cost is the best guess
    cost_basis: Number(holding.avg_cost), // what you really paid, for realized profit later
    notes: 'Starting position',
  }));
  const { error } = await client.from('transactions').insert(rows);
  backWith(error ? `Could not start tracking: ${error.message}` : `Tracking started with ${rows.length} holdings at today's prices.`);
}

function readTrade(formData: FormData): TradeInput & { kind: 'buy' | 'sell' } {
  return {
    kind: String(formData.get('kind')) === 'sell' ? 'sell' : 'buy',
    quantity: positiveNumber(formData, 'quantity') ?? 0,
    price: positiveNumber(formData, 'price') ?? 0,
    fees: positiveNumber(formData, 'fees') ?? 0,
  };
}

// A buy, sell or dividend. Buys and sells also update the holding, so the Portfolio and Risk pages stay right.
// fees_auto=1 (the stock page form): blank fees mean the usual brokerage + levies, as the Telegram bot does.
export async function recordTrade(formData: FormData) {
  const { client, user } = await requireUser();
  const backTo = returnPath(formData);
  const kind = String(formData.get('kind') ?? '');
  if (!TRADE_KINDS.includes(kind)) backWith('Pick buy, sell or dividend.', backTo);
  const stock = await resolveStock(String(formData.get('symbol') ?? ''));
  if (!stock) backWith('Unknown symbol.', backTo);
  const trade = readTrade(formData);
  const feesLeftBlank = String(formData.get('fees') ?? '').trim() === '';
  if (feesLeftBlank && formData.get('fees_auto') === '1') trade.fees = typicalFees(trade.quantity, trade.price);
  const result = await saveTrade(client, {
    userId: user.id,
    stockId: stock.id,
    symbol: stock.symbol,
    kind: kind as 'buy' | 'sell' | 'dividend',
    tradeDate: String(formData.get('trade_date') ?? '') || todaySLT(),
    quantity: trade.quantity,
    price: trade.price,
    fees: trade.fees,
    amount: positiveNumber(formData, 'amount') ?? undefined,
    notes: String(formData.get('notes') ?? '').trim() || null,
    targetPrice: positiveNumber(formData, 'target_price'),
    stopPrice: positiveNumber(formData, 'stop_price'),
    source: 'app',
  });
  backWith(result.message, backTo);
}

// Delete a wrongly entered trade and undo its effect on the holding.
export async function deleteTrade(formData: FormData) {
  const { client, user } = await requireUser();
  const result = await removeTrade(client, user.id, Number(formData.get('id')));
  backWith(result.message);
}

const MAX_IMPORT_MESSAGES = 3;

// A broker trade-history CSV: trades after tracking started are added in date order (holdings updated as they go).
export async function importTrades(formData: FormData) {
  const { client, user } = await requireUser();
  const file = formData.get('file');
  const pasted = String(formData.get('csv_text') ?? '');
  const text = file instanceof File && file.size > 0 ? await file.text() : pasted;
  const parsed = parseTradesCsv(text);
  if (parsed.trades.length === 0) backWith(parsed.errors[0] ?? 'No trades found in the file.');

  const { data: existing } = await client.from('transactions').select('stock_id, trade_date, kind, quantity, price').order('trade_date');
  if (!existing || existing.length === 0) backWith('Press "Start tracking" first: imported trades are added on top of your starting positions.');
  const trackingStart = existing[0].trade_date as string;

  // One query for the stock list instead of one per row.
  const { data: stocks } = await getServiceClient().from('stocks').select('id, symbol');
  const bySymbol = new Map<string, { id: number; symbol: string }>();
  for (const stock of stocks ?? []) {
    bySymbol.set(stock.symbol, stock);
    const base = stock.symbol.split('.')[0];
    if (!bySymbol.has(base)) bySymbol.set(base, stock);
  }
  const plan = planImport(
    parsed.trades,
    (symbol) => bySymbol.get(symbol),
    existing.map((row) => ({ stockId: row.stock_id, tradeDate: row.trade_date, kind: row.kind, quantity: Number(row.quantity), price: Number(row.price) })),
    trackingStart,
  );

  let added = 0;
  const problems: string[] = [];
  for (const trade of plan.toAdd) {
    const result = await saveTrade(client, {
      userId: user.id,
      stockId: trade.stockId,
      symbol: trade.stockSymbol,
      kind: trade.kind,
      tradeDate: trade.tradeDate,
      quantity: trade.quantity,
      price: trade.price,
      fees: trade.fees,
      notes: 'Imported from trade history',
      source: 'import',
    });
    if (result.ok) added += 1;
    else problems.push(`row ${trade.row} (${trade.symbol}): ${result.message}`);
  }

  const parts = [`${added} trades added`];
  if (plan.alreadyRecorded > 0) parts.push(`${plan.alreadyRecorded} duplicates skipped`);
  if (plan.beforeTracking > 0) parts.push(`${plan.beforeTracking} from before tracking started skipped (they are in your starting positions)`);
  if (plan.unknownSymbols.length > 0) parts.push(`unknown symbols: ${plan.unknownSymbols.join(', ')}`);
  if (parsed.errors.length > 0) parts.push(`${parsed.errors.length} rows could not be read`);
  if (problems.length > 0) parts.push(`failed: ${problems.slice(0, MAX_IMPORT_MESSAGES).join('; ')}`);
  backWith(parts.join('. ') + '.');
}

// Wipe the trade history (holdings are kept) so tracking can start again from today.
export async function restartTracking() {
  const { client } = await requireUser();
  const { error } = await client.from('transactions').delete().gte('id', 0);
  backWith(error ? `Could not reset: ${error.message}` : 'History cleared. Press "Start tracking" to begin again from today.');
}

const MAX_GOAL_YEARS = 50;
const MAX_EXPECTED_PCT = 50;

function optionalNumber(formData: FormData, field: string): number | null {
  const text = String(formData.get(field) ?? '').replace(/,/g, '').trim();
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export async function saveGoal(formData: FormData) {
  const { client, user } = await requireUser();
  const goalRs = positiveNumber(formData, 'goal_rs');
  const years = positiveNumber(formData, 'goal_years');
  const monthlyRs = optionalNumber(formData, 'goal_monthly_rs') ?? 0;
  const expectedPct = optionalNumber(formData, 'goal_expected_pct');
  if (goalRs === null) backWith('Enter the amount you want to reach, for example 10000000.');
  if (years === null || years > MAX_GOAL_YEARS) backWith(`Enter the number of years, from 1 to ${MAX_GOAL_YEARS}.`);
  if (monthlyRs < 0) backWith('The monthly amount cannot be negative.');
  if (expectedPct !== null && (expectedPct < 0 || expectedPct > MAX_EXPECTED_PCT)) backWith(`The expected return must be from 0 to ${MAX_EXPECTED_PCT}%.`);
  const { error } = await client.from('user_settings').upsert({
    user_id: user.id,
    goal_rs: goalRs,
    goal_years: years,
    goal_monthly_rs: monthlyRs,
    goal_expected_pct: expectedPct,
    updated_at: new Date().toISOString(),
  });
  backWith(error ? `Saving failed: ${error.message}` : 'Goal saved. The weekly Telegram report tracks it.');
}

export async function saveInflationRate(formData: FormData) {
  const { client, user } = await requireUser();
  const rate = optionalNumber(formData, 'inflation_rate_pct');
  if (rate === null || rate < -10 || rate > 100) backWith('Enter the yearly inflation as a percentage, for example 5.2.');
  const { error } = await client.from('user_settings').upsert({ user_id: user.id, inflation_rate_pct: rate, updated_at: new Date().toISOString() });
  backWith(error ? `Saving failed: ${error.message}` : `Inflation set to ${rate}%.`);
}

export async function saveTbillRate(formData: FormData) {
  const { client, user } = await requireUser();
  const rate = positiveNumber(formData, 'tbill_rate_pct');
  if (rate === null) backWith('Enter the T-bill yield as a percentage, for example 8.5.');
  const { error } = await client.from('user_settings').upsert({ user_id: user.id, tbill_rate_pct: rate, updated_at: new Date().toISOString() });
  backWith(error ? `Saving failed: ${error.message}` : `T-bill rate set to ${rate}%.`);
}
