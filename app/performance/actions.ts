'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { SupabaseClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/db/session';
import { getLastCloses } from '@/lib/db/queries';
import { todaySLT } from '@/lib/dates';
import { resolveStock } from '@/lib/portfolio/stocks';
import { applyTrade, HoldingState, reverseTrade, TradeError, TradeInput } from '@/lib/performance/holdings';

const PAGE = '/performance';
const TRADE_KINDS = ['buy', 'sell', 'dividend'];

async function requireUser() {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  return { client, user };
}

function backWith(message: string): never {
  revalidatePath(PAGE);
  revalidatePath('/portfolio');
  revalidatePath('/risk');
  redirect(`${PAGE}?message=${encodeURIComponent(message)}`);
}

function positiveNumber(formData: FormData, field: string): number | null {
  const value = Number(String(formData.get(field) ?? '').replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function loadHolding(client: SupabaseClient, stockId: number): Promise<HoldingState | null> {
  const { data } = await client.from('holdings').select('quantity, avg_cost').eq('stock_id', stockId).maybeSingle();
  if (!data) return null;
  return { quantity: Number(data.quantity), avgCost: Number(data.avg_cost) };
}

async function saveHolding(client: SupabaseClient, userId: string, stockId: number, holding: HoldingState | null) {
  if (holding === null) {
    await client.from('holdings').delete().eq('stock_id', stockId);
    return;
  }
  await client
    .from('holdings')
    .upsert({ user_id: userId, stock_id: stockId, quantity: holding.quantity, avg_cost: holding.avgCost }, { onConflict: 'user_id,stock_id' });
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
export async function recordTrade(formData: FormData) {
  const { client, user } = await requireUser();
  const kind = String(formData.get('kind') ?? '');
  if (!TRADE_KINDS.includes(kind)) backWith('Pick buy, sell or dividend.');
  const stock = await resolveStock(String(formData.get('symbol') ?? ''));
  if (!stock) backWith('Unknown symbol.');
  const tradeDate = String(formData.get('trade_date') ?? '') || todaySLT();
  const notes = String(formData.get('notes') ?? '').trim() || null;

  if (kind === 'dividend') {
    const amount = positiveNumber(formData, 'amount');
    if (amount === null) backWith('Enter the dividend you received in rupees.');
    const { error } = await client.from('transactions').insert({ user_id: user.id, stock_id: stock.id, trade_date: tradeDate, kind, amount, notes });
    backWith(error ? `Saving failed: ${error.message}` : `Dividend of Rs ${amount} from ${stock.symbol} saved.`);
  }

  const trade = readTrade(formData);
  if (trade.quantity === 0 || trade.price === 0) backWith('Quantity and price must be positive numbers.');
  const oldHolding = await loadHolding(client, stock.id);
  let newHolding: HoldingState | null;
  try {
    newHolding = applyTrade(oldHolding, trade);
  } catch (error) {
    if (error instanceof TradeError) backWith(error.message);
    throw error;
  }

  const { error } = await client.from('transactions').insert({
    user_id: user.id,
    stock_id: stock.id,
    trade_date: tradeDate,
    kind: trade.kind,
    quantity: trade.quantity,
    price: trade.price,
    fees: trade.fees,
    notes,
    target_price: positiveNumber(formData, 'target_price'),
    stop_price: positiveNumber(formData, 'stop_price'),
    cost_basis: trade.kind === 'sell' ? (oldHolding?.avgCost ?? null) : null, // realized profit = proceeds - this x shares
  });
  if (error) backWith(`Saving failed: ${error.message}`);
  await saveHolding(client, user.id, stock.id, newHolding);
  backWith(`${trade.kind === 'buy' ? 'Bought' : 'Sold'} ${trade.quantity} ${stock.symbol} saved; your holding is updated.`);
}

// Delete a wrongly entered trade and undo its effect on the holding.
export async function deleteTrade(formData: FormData) {
  const { client, user } = await requireUser();
  const id = Number(formData.get('id'));
  const { data: row } = await client.from('transactions').select('id, stock_id, kind, quantity, price, fees').eq('id', id).maybeSingle();
  if (!row) backWith('Trade not found.');
  if (row.kind === 'opening') backWith('Starting positions can only be removed with "Start again".');

  if (row.kind === 'buy' || row.kind === 'sell') {
    const trade: TradeInput = { kind: row.kind, quantity: Number(row.quantity), price: Number(row.price), fees: Number(row.fees ?? 0) };
    try {
      await saveHolding(client, user.id, row.stock_id, reverseTrade(await loadHolding(client, row.stock_id), trade));
    } catch (error) {
      if (error instanceof TradeError) backWith(error.message);
      throw error;
    }
  }
  const { error } = await client.from('transactions').delete().eq('id', id);
  backWith(error ? `Deleting failed: ${error.message}` : 'Trade deleted.');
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

export async function saveTbillRate(formData: FormData) {
  const { client, user } = await requireUser();
  const rate = positiveNumber(formData, 'tbill_rate_pct');
  if (rate === null) backWith('Enter the T-bill yield as a percentage, for example 8.5.');
  const { error } = await client.from('user_settings').upsert({ user_id: user.id, tbill_rate_pct: rate, updated_at: new Date().toISOString() });
  backWith(error ? `Saving failed: ${error.message}` : `T-bill rate set to ${rate}%.`);
}
