// Director dealings: what company insiders bought and sold of their own shares. Pure.
// Directors buy for one main reason (they expect the price to rise); they sell for many (tax, school fees, a house),
// so purchases tell you more than sales.
import { CseDealingTrade } from '@/lib/sources/cse';
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';

export interface DealingTotals {
  boughtShares: number;
  boughtValue: number;
  soldShares: number;
  soldValue: number;
  firstTradeDate: string | null;
  lastTradeDate: string | null;
}

export interface DirectorDealingRow extends DealingTotals {
  announcementId: number;
  stockId: number;
  symbol: string;
  announcedOn: string | null;
  directorNames: string | null;
  directorRole: string | null;
  ownAccount: boolean;
  relatedParty: string | null;
  url: string | null;
}

export type DealingLean = 'buying' | 'selling' | 'mixed';

export interface StockDealingSummary {
  stockId: number;
  symbol: string;
  boughtValue: number;
  soldValue: number;
  netValue: number; // bought - sold, Rs
  purchases: number; // announcements with buying
  sales: number; // announcements with selling
  lastDate: string | null;
  lean: DealingLean;
}

// Small trades (a few hundred shares) are usually housekeeping, not a view on the company.
export const MEANINGFUL_DEALING_RS = 1_000_000;
// Net buying (or selling) must be clearly bigger than the other side to call it a lean.
const LEAN_RATIO = 2;

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

export function totalsFromTrades(trades: CseDealingTrade[]): DealingTotals {
  const totals: DealingTotals = { boughtShares: 0, boughtValue: 0, soldShares: 0, soldValue: 0, firstTradeDate: null, lastTradeDate: null };
  for (const trade of trades) {
    const value = trade.quantity * (trade.price ?? 0);
    if (trade.side === 'buy') {
      totals.boughtShares += trade.quantity;
      totals.boughtValue += value;
    }
    if (trade.side === 'sell') {
      totals.soldShares += trade.quantity;
      totals.soldValue += value;
    }
    if (!trade.date) continue;
    if (!totals.firstTradeDate || trade.date < totals.firstTradeDate) totals.firstTradeDate = trade.date;
    if (!totals.lastTradeDate || trade.date > totals.lastTradeDate) totals.lastTradeDate = trade.date;
  }
  return totals;
}

function whoText(row: DirectorDealingRow): string {
  const name = row.directorNames ?? 'A director';
  const role = row.directorRole ? ` (${row.directorRole})` : '';
  const through = !row.ownAccount && row.relatedParty ? ` through ${row.relatedParty}` : '';
  return `${name}${role}${through}`;
}

function sideText(verb: string, shares: number, value: number): string {
  const amount = value > 0 ? ` for about ${formatRupeesShort(value)}` : '';
  return `${verb} ${formatNumber(shares, 0)} shares${amount}`;
}

// "RFL: Mr. Kim Leng Yeoh (Managing Director) bought 61,629 shares for about Rs 1.5 mn (25 Nov)".
export function dealingSentence(row: DirectorDealingRow): string {
  const parts: string[] = [];
  if (row.boughtShares > 0) parts.push(sideText('bought', row.boughtShares, row.boughtValue));
  if (row.soldShares > 0) parts.push(sideText('sold', row.soldShares, row.soldValue));
  if (parts.length === 0) parts.push('reported a transfer (not a market purchase or sale)');
  const when = row.lastTradeDate ?? row.announcedOn;
  return `${shortSymbol(row.symbol)}: ${whoText(row)} ${parts.join(' and ')}${when ? ` (${when})` : ''}`;
}

function leanFor(boughtValue: number, soldValue: number): DealingLean {
  if (boughtValue > soldValue * LEAN_RATIO) return 'buying';
  if (soldValue > boughtValue * LEAN_RATIO) return 'selling';
  return 'mixed';
}

// One line per stock, biggest net amount (either way) first.
export function summariseByStock(rows: DirectorDealingRow[]): StockDealingSummary[] {
  const byStock = new Map<number, StockDealingSummary>();
  for (const row of rows) {
    const summary = byStock.get(row.stockId) ?? {
      stockId: row.stockId,
      symbol: row.symbol,
      boughtValue: 0,
      soldValue: 0,
      netValue: 0,
      purchases: 0,
      sales: 0,
      lastDate: null,
      lean: 'mixed' as DealingLean,
    };
    summary.boughtValue += row.boughtValue;
    summary.soldValue += row.soldValue;
    if (row.boughtShares > 0) summary.purchases += 1;
    if (row.soldShares > 0) summary.sales += 1;
    const date = row.lastTradeDate ?? row.announcedOn;
    if (date && (!summary.lastDate || date > summary.lastDate)) summary.lastDate = date;
    byStock.set(row.stockId, summary);
  }
  const summaries = Array.from(byStock.values());
  for (const summary of summaries) {
    summary.netValue = summary.boughtValue - summary.soldValue;
    summary.lean = leanFor(summary.boughtValue, summary.soldValue);
  }
  return summaries.sort((a, b) => Math.abs(b.netValue) - Math.abs(a.netValue));
}

export function isMeaningful(summary: StockDealingSummary): boolean {
  return Math.abs(summary.netValue) >= MEANINGFUL_DEALING_RS;
}

function countText(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// "Directors bought Rs 1.5 mn more than they sold (3 purchases, 1 sale)."
export function summarySentence(summary: StockDealingSummary): string {
  const counts = `${countText(summary.purchases, 'purchase')}, ${countText(summary.sales, 'sale')}`;
  const name = shortSymbol(summary.symbol);
  if (summary.lean === 'buying') return `${name}: directors bought ${formatRupeesShort(summary.netValue)} more than they sold (${counts}).`;
  if (summary.lean === 'selling') return `${name}: directors sold ${formatRupeesShort(-summary.netValue)} more than they bought (${counts}).`;
  return `${name}: directors both bought (${formatRupeesShort(summary.boughtValue)}) and sold (${formatRupeesShort(summary.soldValue)}) (${counts}).`;
}

export const DEALINGS_NOTE =
  'Directors must report their trades within days (CSE rule 7.7.1). Buying with their own money is the stronger signal; selling often has personal reasons.';
