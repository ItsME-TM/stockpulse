// Reads a broker trade-history CSV (e.g. ATrad's), and decides which rows to add. Pure.
// Column names are matched loosely, the way the holdings import does it.
import { findColumn, splitCsvLine } from './csv';
import { typicalFees } from '@/lib/telegram/trades';

export interface ImportedTrade {
  row: number; // line number in the file, for messages
  tradeDate: string;
  symbol: string;
  kind: 'buy' | 'sell';
  quantity: number;
  price: number;
  fees: number;
  feesGuessed: boolean;
}

export interface TradesCsvResult {
  trades: ImportedTrade[];
  errors: string[];
}

const DATE_HEADERS = ['date'];
const SYMBOL_HEADERS = ['symbol', 'security', 'stock', 'code', 'ticker'];
const SIDE_HEADERS = ['side', 'type', 'buy/sell', 'b/s', 'transaction', 'action', 'order'];
const QUANTITY_HEADERS = ['quantity', 'qty', 'shares', 'volume', 'units'];
const PRICE_HEADERS = ['price', 'rate'];
const FEE_HEADERS = ['commission', 'fee', 'charge', 'brokerage'];
const NET_HEADERS = ['net', 'amount', 'consideration', 'value'];

const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

function toNumber(text: string | undefined): number | null {
  const cleaned = (text ?? '').replace(/[^0-9.\-]/g, '');
  if (cleaned === '' || cleaned === '-') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

// 2026-11-25, 25/11/2026, 25-11-2026, 25-Nov-2026, 25 Nov 2026. Day first, as Sri Lankan brokers write dates.
export function parseTradeDate(text: string): string | null {
  const value = text.trim();
  let match = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  match = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  match = value.match(/^(\d{1,2})[\s/-]([A-Za-z]{3})[a-z]*[\s/-](\d{4})/);
  if (match && MONTHS[match[2].toLowerCase()]) return `${match[3]}-${MONTHS[match[2].toLowerCase()]}-${match[1].padStart(2, '0')}`;
  return null;
}

export function parseSide(text: string): 'buy' | 'sell' | null {
  const word = text.trim().toLowerCase();
  if (word.startsWith('b') || word.startsWith('purchase')) return 'buy';
  if (word.startsWith('s')) return 'sell';
  return null;
}

export function parseTradesCsv(text: string): TradesCsvResult {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) return { trades: [], errors: ['The CSV needs a header row and at least one trade.'] };
  const headers = splitCsvLine(lines[0]).map((header) => header.toLowerCase());
  const columns = {
    date: findColumn(headers, DATE_HEADERS),
    symbol: findColumn(headers, SYMBOL_HEADERS),
    side: findColumn(headers, SIDE_HEADERS),
    quantity: findColumn(headers, QUANTITY_HEADERS),
    price: findColumn(headers, PRICE_HEADERS),
    fees: findColumn(headers, FEE_HEADERS),
    net: findColumn(headers, NET_HEADERS),
  };
  if (columns.date === -1 || columns.symbol === -1 || columns.side === -1 || columns.quantity === -1 || columns.price === -1) {
    return { trades: [], errors: ['Could not find date, symbol, buy/sell, quantity and price columns in the header row.'] };
  }

  const trades: ImportedTrade[] = [];
  const errors: string[] = [];
  lines.slice(1).forEach((line, index) => {
    const cells = splitCsvLine(line);
    const row = index + 2;
    const tradeDate = parseTradeDate(cells[columns.date] ?? '');
    const symbol = (cells[columns.symbol] ?? '').trim().toUpperCase();
    const kind = parseSide(cells[columns.side] ?? '');
    const quantity = toNumber(cells[columns.quantity]);
    const price = toNumber(cells[columns.price]);
    if (!tradeDate || !symbol || !kind || !quantity || quantity <= 0 || !price || price <= 0) {
      errors.push(`Row ${row}: could not read the date, symbol, buy/sell, quantity or price`);
      return;
    }
    // Fees: the fee column, else the gap between the net amount and shares x price, else the usual rate.
    let fees = columns.fees === -1 ? null : toNumber(cells[columns.fees]);
    const net = columns.net === -1 ? null : toNumber(cells[columns.net]);
    if (fees === null && net !== null) fees = Math.abs(Math.abs(net) - quantity * price);
    const feesGuessed = fees === null;
    trades.push({ row, tradeDate, symbol, kind, quantity, price, fees: fees ?? typicalFees(quantity, price), feesGuessed });
  });
  return { trades, errors };
}

export interface ExistingTrade {
  stockId: number;
  tradeDate: string;
  kind: string;
  quantity: number | null;
  price: number | null;
}

export interface ImportPlan {
  toAdd: (ImportedTrade & { stockId: number; stockSymbol: string })[];
  alreadyRecorded: number;
  beforeTracking: number;
  unknownSymbols: string[];
}

// Oldest first; skips trades already recorded and trades on or before the day tracking started
// (those are already inside your starting positions).
export function planImport(trades: ImportedTrade[], stockFor: (symbol: string) => { id: number; symbol: string } | undefined, existing: ExistingTrade[], trackingStart: string): ImportPlan {
  const recorded = new Set(existing.map((trade) => `${trade.stockId}|${trade.tradeDate}|${trade.kind}|${trade.quantity}|${trade.price}`));
  const plan: ImportPlan = { toAdd: [], alreadyRecorded: 0, beforeTracking: 0, unknownSymbols: [] };
  const sorted = [...trades].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate) || a.row - b.row);
  for (const trade of sorted) {
    const stock = stockFor(trade.symbol);
    if (!stock) {
      if (!plan.unknownSymbols.includes(trade.symbol)) plan.unknownSymbols.push(trade.symbol);
      continue;
    }
    if (trade.tradeDate <= trackingStart) {
      plan.beforeTracking += 1;
      continue;
    }
    const key = `${stock.id}|${trade.tradeDate}|${trade.kind}|${trade.quantity}|${trade.price}`;
    if (recorded.has(key)) {
      plan.alreadyRecorded += 1;
      continue;
    }
    recorded.add(key);
    plan.toAdd.push({ ...trade, stockId: stock.id, stockSymbol: stock.symbol });
  }
  return plan;
}
