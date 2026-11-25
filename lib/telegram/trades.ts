// Reads trade commands typed in Telegram. Pure.
//   /buy JKH 1000 18.50 stop 16 target 25 cheap vs peers after strong results
//   /sell JKH 500 21.40 took profit at my target
//   /dividend JKH 2750
// Words after the numbers (and after "stop X" / "target X") become your reason in the decision journal.
import { TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';

export interface ParsedTrade {
  kind: 'buy' | 'sell' | 'dividend';
  symbol: string;
  quantity?: number;
  price?: number;
  amount?: number;
  fees?: number;
  stopPrice: number | null;
  targetPrice: number | null;
  reason: string | null;
}

export type TradeParse = { ok: true; trade: ParsedTrade } | { ok: false; message: string };

export const TRADE_USAGE = [
  '/buy SYMBOL SHARES PRICE [stop X] [target Y] [your reason]',
  '/sell SYMBOL SHARES PRICE [your reason]',
  '/dividend SYMBOL AMOUNT_RECEIVED',
  '/undo (removes the last trade you sent from Telegram, within 30 minutes)',
].join('\n');

function toNumber(text: string | undefined): number | null {
  if (!text) return null;
  const value = Number(text.replace(/,/g, '').replace(/^rs\.?/i, ''));
  return Number.isFinite(value) ? value : null;
}

// Fees as on a normal contract note, rounded to the rupee, when you do not type them.
export function typicalFees(quantity: number, price: number): number {
  return Math.round(quantity * price * TYPICAL_FEE_RATE);
}

export function parseTradeCommand(kind: 'buy' | 'sell' | 'dividend', rawArgs: string[]): TradeParse {
  const [symbol, ...rest] = rawArgs;
  if (!symbol) return { ok: false, message: `Usage:\n${TRADE_USAGE}` };

  if (kind === 'dividend') {
    const amount = toNumber(rest[0]);
    if (amount === null || amount <= 0) return { ok: false, message: 'Usage: /dividend SYMBOL AMOUNT_RECEIVED, for example /dividend MELS 2750' };
    return { ok: true, trade: { kind, symbol: symbol.toUpperCase(), amount, stopPrice: null, targetPrice: null, reason: rest.slice(1).join(' ') || null } };
  }

  const quantity = toNumber(rest[0]);
  const price = toNumber(rest[1]);
  if (quantity === null || price === null || quantity <= 0 || price <= 0) {
    return { ok: false, message: `Usage: /${kind} SYMBOL SHARES PRICE, for example /${kind} JKH 1000 18.50` };
  }

  let stopPrice: number | null = null;
  let targetPrice: number | null = null;
  const words: string[] = [];
  for (let index = 2; index < rest.length; index += 1) {
    const word = rest[index].toLowerCase();
    const next = toNumber(rest[index + 1]);
    if ((word === 'stop' || word === 'target') && next !== null) {
      if (word === 'stop') stopPrice = next;
      if (word === 'target') targetPrice = next;
      index += 1;
      continue;
    }
    words.push(rest[index]);
  }
  if (stopPrice !== null && stopPrice >= price) return { ok: false, message: 'The stop must be below the price you paid.' };
  if (targetPrice !== null && targetPrice <= price) return { ok: false, message: 'The target must be above the price you paid.' };

  return {
    ok: true,
    trade: {
      kind,
      symbol: symbol.toUpperCase(),
      quantity,
      price,
      fees: typicalFees(quantity, price),
      stopPrice,
      targetPrice,
      reason: words.join(' ') || null,
    },
  };
}
