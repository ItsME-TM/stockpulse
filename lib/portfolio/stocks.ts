import { getServiceClient } from '@/lib/db/server';

// "John Keells Holdings PLC" -> "John Keells Holdings", used to find the company in the news.
export function defaultAliases(name: string, symbol: string): string[] {
  const shortName = name.replace(/\b(PLC|LIMITED|LTD|\(PVT\))\b\.?/gi, '').replace(/\s+/g, ' ').trim();
  const firstTwoWords = shortName.split(' ').slice(0, 2).join(' ');
  return Array.from(new Set([shortName, firstTwoWords, symbol.split('.')[0]].filter((alias) => alias.length >= 3)));
}

export interface StockRow {
  id: number;
  symbol: string;
  name: string;
  aliases: string[] | null;
}

// Accepts "JKH" or "JKH.N0000". Fills in news-matching aliases the first time a stock is tracked.
export async function resolveStock(symbolInput: string) {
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
