'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { getServiceClient } from '@/lib/db/server';
import { parseHoldingsCsv } from '@/lib/portfolio/csv';

async function requireUser() {
  const { client, user } = await getCurrentUser();
  if (!user) redirect('/login');
  return { client, user };
}

// "John Keells Holdings PLC" -> "John Keells Holdings", used to find the company in the news.
function defaultAliases(name: string, symbol: string): string[] {
  const shortName = name.replace(/\b(PLC|LIMITED|LTD|\(PVT\))\b\.?/gi, '').replace(/\s+/g, ' ').trim();
  const firstTwoWords = shortName.split(' ').slice(0, 2).join(' ');
  return Array.from(new Set([shortName, firstTwoWords, symbol.split('.')[0]].filter((alias) => alias.length >= 3)));
}

// Accepts "JKH" or "JKH.N0000". Fills in news-matching aliases the first time a stock is tracked.
async function resolveStock(symbolInput: string) {
  const db = getServiceClient();
  const symbol = symbolInput.trim().toUpperCase();
  const { data: exact } = await db.from('stocks').select('id, symbol, name, aliases').eq('symbol', symbol).maybeSingle();
  let stock = exact;
  if (!stock) {
    const { data: prefixed } = await db.from('stocks').select('id, symbol, name, aliases').ilike('symbol', `${symbol}.%`).limit(1);
    stock = prefixed?.[0] ?? null;
  }
  if (!stock) return null;
  if (!stock.aliases || stock.aliases.length === 0) {
    await db.from('stocks').update({ aliases: defaultAliases(stock.name, stock.symbol) }).eq('id', stock.id);
  }
  return stock;
}

export async function addHolding(formData: FormData) {
  const { client, user } = await requireUser();
  const stock = await resolveStock(String(formData.get('symbol') ?? ''));
  const quantity = Number(formData.get('quantity'));
  const avgCost = Number(formData.get('avg_cost'));
  if (!stock) redirect('/portfolio?error=' + encodeURIComponent('Unknown symbol. Run the market-data backfill first to load the stock list.'));
  if (!(quantity > 0) || !(avgCost > 0)) redirect('/portfolio?error=' + encodeURIComponent('Quantity and average cost must be positive numbers.'));

  await client.from('holdings').upsert(
    {
      user_id: user.id,
      stock_id: stock.id,
      quantity,
      avg_cost: avgCost,
      bought_on: String(formData.get('bought_on') ?? '') || null,
      notes: String(formData.get('notes') ?? '') || null,
    },
    { onConflict: 'user_id,stock_id' },
  );
  revalidatePath('/portfolio');
}

export async function removeHolding(formData: FormData) {
  const { client } = await requireUser();
  await client.from('holdings').delete().eq('id', String(formData.get('id')));
  revalidatePath('/portfolio');
}

export async function importCsv(formData: FormData) {
  const { client, user } = await requireUser();
  const file = formData.get('file');
  const pasted = String(formData.get('csv_text') ?? '');
  const text = file instanceof File && file.size > 0 ? await file.text() : pasted;

  const { holdings, errors } = parseHoldingsCsv(text);
  const unknown: string[] = [];
  let imported = 0;

  for (const holding of holdings) {
    const stock = await resolveStock(holding.symbol);
    if (!stock) {
      unknown.push(holding.symbol);
      continue;
    }
    const { error } = await client
      .from('holdings')
      .upsert({ user_id: user.id, stock_id: stock.id, quantity: holding.quantity, avg_cost: holding.avgCost }, { onConflict: 'user_id,stock_id' });
    if (!error) imported += 1;
  }

  const problems = [...errors, ...unknown.map((symbol) => `Unknown symbol ${symbol}`)];
  revalidatePath('/portfolio');
  redirect(`/portfolio?imported=${imported}` + (problems.length > 0 ? `&error=${encodeURIComponent(problems.slice(0, 5).join('; '))}` : ''));
}

export async function addWatch(formData: FormData) {
  const { client, user } = await requireUser();
  const stock = await resolveStock(String(formData.get('symbol') ?? ''));
  if (!stock) redirect('/portfolio?error=' + encodeURIComponent('Unknown symbol.'));
  await client.from('watchlist').upsert({ user_id: user.id, stock_id: stock.id }, { onConflict: 'user_id,stock_id' });
  revalidatePath('/portfolio');
}

export async function removeWatch(formData: FormData) {
  const { client, user } = await requireUser();
  await client.from('watchlist').delete().eq('user_id', user.id).eq('stock_id', Number(formData.get('stock_id')));
  revalidatePath('/portfolio');
}
