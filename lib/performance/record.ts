// Records and removes trades, keeping the holding in step. Shared by the Performance page, the Telegram bot and the
// trade-history import. Every query filters by userId, so it is safe with the service client (no RLS) as well.
import { SupabaseClient } from '@supabase/supabase-js';
import { applyShareChange, applyTrade, HoldingState, reverseTrade, TradeError, TradeInput } from './holdings';
import { actionSentence, applyActionToHolding, AUTOMATIC_KINDS, ShareAction } from '@/lib/actions/actions';

export type TradeSource = 'app' | 'telegram' | 'import';

export interface TradeRequest {
  userId: string;
  stockId: number;
  symbol: string;
  kind: 'buy' | 'sell' | 'dividend';
  tradeDate: string;
  quantity?: number;
  price?: number;
  fees?: number;
  amount?: number; // dividend received, rupees
  notes?: string | null;
  targetPrice?: number | null;
  stopPrice?: number | null;
  source: TradeSource;
}

export type RecordResult = { ok: true; message: string; transactionId: number | null } | { ok: false; message: string };

export async function loadHolding(db: SupabaseClient, userId: string, stockId: number): Promise<HoldingState | null> {
  const { data } = await db.from('holdings').select('quantity, avg_cost').eq('user_id', userId).eq('stock_id', stockId).maybeSingle();
  if (!data) return null;
  return { quantity: Number(data.quantity), avgCost: Number(data.avg_cost) };
}

export async function saveHolding(db: SupabaseClient, userId: string, stockId: number, holding: HoldingState | null): Promise<void> {
  if (holding === null) {
    await db.from('holdings').delete().eq('user_id', userId).eq('stock_id', stockId);
    return;
  }
  await db.from('holdings').upsert({ user_id: userId, stock_id: stockId, quantity: holding.quantity, avg_cost: holding.avgCost }, { onConflict: 'user_id,stock_id' });
}

export async function recordTrade(db: SupabaseClient, request: TradeRequest): Promise<RecordResult> {
  if (request.kind === 'dividend') {
    if (!request.amount || request.amount <= 0) return { ok: false, message: 'Enter the dividend you received in rupees.' };
    const { data, error } = await db
      .from('transactions')
      .insert({ user_id: request.userId, stock_id: request.stockId, trade_date: request.tradeDate, kind: 'dividend', amount: request.amount, notes: request.notes ?? null, source: request.source })
      .select('id')
      .single();
    if (error) return { ok: false, message: `Saving failed: ${error.message}` };
    return { ok: true, message: `Dividend of Rs ${request.amount} from ${request.symbol} saved.`, transactionId: data?.id ?? null };
  }

  const trade: TradeInput = { kind: request.kind, quantity: request.quantity ?? 0, price: request.price ?? 0, fees: request.fees ?? 0 };
  if (!(trade.quantity > 0) || !(trade.price > 0)) return { ok: false, message: 'Quantity and price must be positive numbers.' };
  const oldHolding = await loadHolding(db, request.userId, request.stockId);
  let newHolding: HoldingState | null;
  try {
    newHolding = applyTrade(oldHolding, trade);
  } catch (error) {
    if (error instanceof TradeError) return { ok: false, message: error.message };
    throw error;
  }

  const { data, error } = await db
    .from('transactions')
    .insert({
      user_id: request.userId,
      stock_id: request.stockId,
      trade_date: request.tradeDate,
      kind: trade.kind,
      quantity: trade.quantity,
      price: trade.price,
      fees: trade.fees,
      notes: request.notes ?? null,
      target_price: request.targetPrice ?? null,
      stop_price: request.stopPrice ?? null,
      cost_basis: trade.kind === 'sell' ? (oldHolding?.avgCost ?? null) : null, // realized profit = proceeds - this x shares
      source: request.source,
    })
    .select('id')
    .single();
  if (error) return { ok: false, message: `Saving failed: ${error.message}` };
  await saveHolding(db, request.userId, request.stockId, newHolding);
  const verb = trade.kind === 'buy' ? 'Bought' : 'Sold';
  return { ok: true, message: `${verb} ${trade.quantity} ${request.symbol} saved; your holding is updated.`, transactionId: data?.id ?? null };
}

async function isTracking(db: SupabaseClient, userId: string): Promise<boolean> {
  const { count } = await db.from('transactions').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  return (count ?? 0) > 0;
}

// A split / consolidation / bonus / scrip on a stock you hold: the share count and average cost change, the money doesn't.
// When you track performance it is also recorded as a 'split' transaction, so returns and realised profit stay right.
export async function applyShareAction(db: SupabaseClient, userId: string, symbol: string, action: ShareAction & { id: number }): Promise<RecordResult> {
  if (!AUTOMATIC_KINDS.includes(action.kind)) return { ok: false, message: 'A rights issue only changes your shares if you buy the new ones: record that as a buy.' };
  const { data: applied } = await db.from('share_action_applied').select('action_id').eq('user_id', userId).eq('action_id', action.id).maybeSingle();
  if (applied) return { ok: false, message: 'This action is already applied to your holding.' };
  const holding = await loadHolding(db, userId, action.stockId);
  if (!holding) return { ok: false, message: `You don't hold ${symbol}.` };

  const after = applyActionToHolding(holding.quantity, holding.avgCost, action);
  let transactionId: number | null = null;
  if (await isTracking(db, userId)) {
    const { data, error } = await db
      .from('transactions')
      .insert({
        user_id: userId,
        stock_id: action.stockId,
        trade_date: action.exDate,
        kind: 'split',
        quantity: after.sharesAdded,
        price: null,
        fees: 0,
        notes: actionSentence(action),
        source: 'app',
      })
      .select('id')
      .single();
    if (error) return { ok: false, message: `Saving failed: ${error.message}` };
    transactionId = data?.id ?? null;
  }
  await saveHolding(db, userId, action.stockId, { quantity: after.quantity, avgCost: after.avgCost });
  await db.from('share_action_applied').insert({ user_id: userId, action_id: action.id, transaction_id: transactionId });
  return { ok: true, message: `${symbol}: you now hold ${after.quantity.toLocaleString('en-US')} shares (was ${holding.quantity.toLocaleString('en-US')}).`, transactionId };
}

// Deletes a trade and undoes its effect on the holding.
export async function removeTrade(db: SupabaseClient, userId: string, transactionId: number): Promise<RecordResult> {
  const { data: row } = await db.from('transactions').select('id, stock_id, kind, quantity, price, fees').eq('user_id', userId).eq('id', transactionId).maybeSingle();
  if (!row) return { ok: false, message: 'Trade not found.' };
  if (row.kind === 'opening') return { ok: false, message: 'Starting positions can only be removed with "Start again".' };
  if (row.kind === 'buy' || row.kind === 'sell') {
    const trade: TradeInput = { kind: row.kind, quantity: Number(row.quantity), price: Number(row.price), fees: Number(row.fees ?? 0) };
    try {
      await saveHolding(db, userId, row.stock_id, reverseTrade(await loadHolding(db, userId, row.stock_id), trade));
    } catch (error) {
      if (error instanceof TradeError) return { ok: false, message: error.message };
      throw error;
    }
  }
  if (row.kind === 'split') {
    // Take the added shares back off (same money invested), and let the action be applied again later.
    await saveHolding(db, userId, row.stock_id, applyShareChange(await loadHolding(db, userId, row.stock_id), -Number(row.quantity)));
    await db.from('share_action_applied').delete().eq('user_id', userId).eq('transaction_id', transactionId);
  }
  const { error } = await db.from('transactions').delete().eq('user_id', userId).eq('id', transactionId);
  if (error) return { ok: false, message: `Deleting failed: ${error.message}` };
  return { ok: true, message: 'Trade deleted.', transactionId };
}
