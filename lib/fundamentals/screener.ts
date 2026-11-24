// Screener rows, filters, sorting and the plain-language glossary. Pure: data in, rows out.
import { isStale, ratios } from './compute';

export type FiguresSource = 'tradingview' | 'report';

export interface ScreenerRow {
  id: number;
  symbol: string;
  name: string;
  sector: string | null;
  board: string | null;
  price: number | null;
  changePct: number | null;
  marketCap: number | null;
  pe: number | null;
  pbv: number | null;
  epsTtm: number | null;
  epsBasis: string | null;
  navPerShare: number | null;
  roePct: number | null;
  profitGrowthPct: number | null;
  revenueGrowthPct: number | null;
  dividendYieldPct: number | null;
  debtToEquity: number | null;
  betaAspi: number | null;
  fromHighPct: number | null; // % below the 52-week high (negative or 0)
  turnoverYtd: number | null;
  periodEnd: string | null;
  stale: boolean; // earnings numbers come from an old report, so they may be out of date
  sourceUrl: string | null;
  figuresSource: FiguresSource | null; // where P/E, EPS, book value ... came from
  figuresUpdated: string | null; // date the TradingView figures were saved (YYYY-MM-DD)
  onTradingView: boolean; // listed by TradingView recently; mostly ordinary shares (preference shares, rights etc. are not)
}

export interface ScreenerSource {
  id: number;
  symbol: string;
  name: string;
  sector: string | null;
  board: string | null;
  stats: Record<string, unknown> | null; // CSE stats (with daily close / market cap filled in)
  fundamentals: Record<string, unknown> | null; // read from quarterly report PDFs
  ratios: Record<string, unknown> | null; // TradingView, refreshed daily
}

// TradingView figures older than this are treated as missing (the daily job has been failing).
const RATIOS_FRESH_DAYS = 10;
const LOCAL_CURRENCY = 'LKR';

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = num(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function daysBetween(fromDate: string, toDate: string): number {
  return (Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000;
}

// Fresh TradingView ratios, or null when there are none or they are too old to trust.
function savedDate(row: Record<string, unknown>): string | null {
  const date = String(row.updated_at ?? '').slice(0, 10);
  return date || null;
}

function freshRatios(row: Record<string, unknown> | null, today: string): Record<string, unknown> | null {
  if (!row) return null;
  const updated = savedDate(row);
  if (!updated || daysBetween(updated, today) > RATIOS_FRESH_DAYS) return null;
  return row;
}

interface EarningsFigures {
  pe: number | null;
  pbv: number | null;
  epsTtm: number | null;
  epsBasis: string | null;
  navPerShare: number | null;
  roePct: number | null;
  profitGrowthPct: number | null;
  revenueGrowthPct: number | null;
  periodEnd: string | null;
  stale: boolean;
  sourceUrl: string | null;
  figuresSource: FiguresSource | null;
}

// P/BV means nothing when the company owes more than it owns (TradingView then gives a negative P/BV).
function positiveOrNull(value: number | null): number | null {
  return value !== null && value > 0 ? value : null;
}

// TradingView earnings: P/E and P/BV are used as given. EPS and book value are only shown in rupees.
function earningsFromTradingView(ratios: Record<string, unknown>): EarningsFigures {
  const inRupees = (ratios.currency ?? LOCAL_CURRENCY) === LOCAL_CURRENCY;
  return {
    pe: positiveOrNull(num(ratios.pe)),
    pbv: positiveOrNull(num(ratios.pbv)),
    epsTtm: inRupees ? num(ratios.eps_ttm) : null,
    epsBasis: 'trailing_12m',
    navPerShare: inRupees ? num(ratios.book_value_per_share) : null,
    roePct: num(ratios.roe_pct),
    profitGrowthPct: num(ratios.profit_growth_pct),
    revenueGrowthPct: num(ratios.revenue_growth_pct),
    periodEnd: null,
    stale: false,
    sourceUrl: null,
    figuresSource: 'tradingview',
  };
}

// Earnings read from the latest quarterly report PDF; P/E and P/BV use today's price.
function earningsFromReport(fundamentals: Record<string, unknown>, price: number | null, today: string): EarningsFigures {
  const epsTtm = num(fundamentals.eps_ttm);
  const navPerShare = num(fundamentals.nav_per_share);
  const periodEnd = (fundamentals.period_end as string | null) ?? null;
  const { pe, pbv } = ratios(price, epsTtm, navPerShare, (fundamentals.currency as string | null) ?? null);
  const hasFigures = epsTtm !== null || navPerShare !== null;
  return {
    pe,
    pbv,
    epsTtm,
    epsBasis: (fundamentals.eps_basis as string | null) ?? null,
    navPerShare,
    roePct: num(fundamentals.roe_pct),
    profitGrowthPct: num(fundamentals.profit_growth_pct),
    revenueGrowthPct: num(fundamentals.revenue_growth_pct),
    periodEnd,
    stale: periodEnd !== null && isStale(periodEnd, today),
    sourceUrl: (fundamentals.source_url as string | null) ?? null,
    figuresSource: hasFigures ? 'report' : null,
  };
}

// TradingView first (refreshed daily for every stock); the report reader fills stocks TradingView does not cover.
// Prices: CSE stats first (the exchange itself), then TradingView.
export function buildScreenerRow(source: ScreenerSource, today: string): ScreenerRow {
  const stats = source.stats ?? {};
  const tradingView = freshRatios(source.ratios, today);
  const price = firstNumber(stats.last_price, tradingView?.price);
  const high52w = firstNumber(stats.high_52w, tradingView?.high_52w);
  const hasTradingViewEarnings = tradingView !== null && (num(tradingView.eps_ttm) !== null || num(tradingView.pbv) !== null);

  let earnings: EarningsFigures;
  if (hasTradingViewEarnings) earnings = earningsFromTradingView(tradingView);
  else earnings = earningsFromReport(source.fundamentals ?? {}, price, today);

  return {
    id: source.id,
    symbol: source.symbol,
    name: source.name,
    sector: source.sector,
    board: source.board,
    price,
    changePct: firstNumber(stats.change_pct, tradingView?.change_pct),
    marketCap: firstNumber(stats.market_cap, tradingView?.market_cap),
    ...earnings,
    dividendYieldPct: num(tradingView?.dividend_yield_pct),
    debtToEquity: num(tradingView?.debt_to_equity),
    betaAspi: firstNumber(stats.beta_aspi, tradingView?.beta_1y),
    fromHighPct: price !== null && high52w ? ((price - high52w) / high52w) * 100 : null,
    turnoverYtd: num(stats.turnover_ytd),
    figuresUpdated: tradingView ? savedDate(tradingView) : null,
    onTradingView: tradingView !== null,
  };
}

const ORDINARY_SHARE_SUFFIX = '.N0000';

// "JKH" finds JKH.N0000 first (the ordinary share), then any other class such as JKH.X0000.
export function findStockRow(rows: ScreenerRow[], wanted: string): ScreenerRow | undefined {
  const symbol = wanted.trim().toUpperCase();
  if (!symbol) return undefined;
  const exact = rows.find((row) => row.symbol === symbol);
  if (exact) return exact;
  const ordinary = rows.find((row) => row.symbol === symbol + ORDINARY_SHARE_SUFFIX);
  if (ordinary) return ordinary;
  return rows.find((row) => row.symbol.startsWith(symbol + '.'));
}

// Company size bands in rupees (a rough Sri Lankan rule of thumb, not an official CSE definition).
export const SIZE_BANDS = [
  { key: 'large', label: 'Large (over Rs 100 bn)', min: 100e9, max: Infinity },
  { key: 'mid', label: 'Mid (Rs 10-100 bn)', min: 10e9, max: 100e9 },
  { key: 'small', label: 'Small (Rs 1-10 bn)', min: 1e9, max: 10e9 },
  { key: 'micro', label: 'Micro (under Rs 1 bn)', min: 0, max: 1e9 },
];

export interface ScreenerFilters {
  q: string;
  sector: string;
  board: string;
  size: string;
  maxPe: number | null;
  maxPbv: number | null;
  minRoe: number | null;
  minDy: number | null;
  profitable: boolean;
  mine: boolean; // only the stocks in the signed-in user's portfolio
  showAll: boolean; // also show securities TradingView does not list (preference shares, rights, other share classes ...)
  sort: SortKey;
  dir: 'asc' | 'desc';
}

export const SORT_KEYS = ['symbol', 'price', 'changePct', 'marketCap', 'pe', 'pbv', 'epsTtm', 'navPerShare', 'roePct', 'profitGrowthPct', 'dividendYieldPct', 'betaAspi', 'fromHighPct', 'turnoverYtd'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

function numberParam(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseFilters(params: Record<string, string | undefined>): ScreenerFilters {
  const sort = (SORT_KEYS as readonly string[]).includes(params.sort ?? '') ? (params.sort as SortKey) : 'marketCap';
  return {
    q: (params.q ?? '').trim(),
    sector: params.sector ?? '',
    board: params.board ?? '',
    size: params.size ?? '',
    maxPe: numberParam(params.maxPe),
    maxPbv: numberParam(params.maxPbv),
    minRoe: numberParam(params.minRoe),
    minDy: numberParam(params.minDy),
    profitable: params.profitable === '1',
    mine: params.mine === '1',
    showAll: params.all === '1',
    sort,
    dir: params.dir === 'asc' ? 'asc' : 'desc',
  };
}

function matchesSearch(row: ScreenerRow, query: string): boolean {
  if (!query) return true;
  const wanted = query.toLowerCase();
  return row.symbol.toLowerCase().includes(wanted) || row.name.toLowerCase().includes(wanted);
}

function matchesSize(row: ScreenerRow, sizeKey: string): boolean {
  const band = SIZE_BANDS.find((candidate) => candidate.key === sizeKey);
  if (!band) return true;
  return row.marketCap !== null && row.marketCap >= band.min && row.marketCap < band.max;
}

// A "max P/E" filter only keeps stocks that have a P/E (loss-making ones have none).
function withinMax(value: number | null, max: number | null): boolean {
  if (max === null) return true;
  return value !== null && value <= max;
}

// A "minimum" filter only keeps stocks that have the value.
function atLeast(value: number | null, min: number | null): boolean {
  if (min === null) return true;
  return value !== null && value >= min;
}

// Hidden by default: securities TradingView does not list. Only when TradingView data exists at all,
// so a failing ratios job never empties the screener.
export function hiddenByDefault(rows: ScreenerRow[]): ScreenerRow[] {
  if (!rows.some((row) => row.onTradingView)) return [];
  return rows.filter((row) => !row.onTradingView);
}

// myStockIds: the user's holdings. With "mine", every holding is shown, even a preference share TradingView skips.
export function filterRows(rows: ScreenerRow[], filters: ScreenerFilters, myStockIds: Set<number> = new Set()): ScreenerRow[] {
  const showEverything = filters.showAll || filters.mine;
  const hidden = new Set(showEverything ? [] : hiddenByDefault(rows).map((row) => row.id));
  return rows.filter((row) => {
    if (filters.mine && !myStockIds.has(row.id)) return false;
    if (hidden.has(row.id)) return false;
    if (!matchesSearch(row, filters.q)) return false;
    if (filters.sector && row.sector !== filters.sector) return false;
    if (filters.board && row.board !== filters.board) return false;
    if (!matchesSize(row, filters.size)) return false;
    if (!withinMax(row.pe, filters.maxPe)) return false;
    if (!withinMax(row.pbv, filters.maxPbv)) return false;
    if (!atLeast(row.roePct, filters.minRoe)) return false;
    if (!atLeast(row.dividendYieldPct, filters.minDy)) return false;
    if (filters.profitable && (row.epsTtm === null || row.epsTtm <= 0)) return false;
    return true;
  });
}

// Missing values always go to the bottom, whichever way the column is sorted.
export function sortRows(rows: ScreenerRow[], sort: SortKey, dir: 'asc' | 'desc'): ScreenerRow[] {
  const direction = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sort === 'symbol') return a.symbol.localeCompare(b.symbol) * direction;
    const left = a[sort];
    const right = b[sort];
    if (left === null && right === null) return a.symbol.localeCompare(b.symbol);
    if (left === null) return 1;
    if (right === null) return -1;
    return (left - right) * direction;
  });
}

// What each number means, for someone learning to analyse stocks.
export const GLOSSARY = [
  { term: 'Market cap', meaning: 'Price x number of shares: what the market says the whole company is worth. Bigger companies are usually steadier.' },
  {
    term: 'EPS (last 12 months)',
    meaning: 'Earnings per share: the profit for shareholders over the last year, divided by the number of shares. Negative means a loss.',
  },
  {
    term: 'P/E',
    meaning:
      'Price / EPS: how many years of current profit you pay for. Lower can mean cheaper (or a business in trouble); higher means investors expect growth. Compare within the same sector. Empty for loss-making companies.',
  },
  { term: 'Book value per share (NAV)', meaning: 'What the company owns minus what it owes, per share, from its latest balance sheet.' },
  {
    term: 'P/BV',
    meaning: 'Price / book value per share. Below 1 means you pay less than the accounting value of the assets; common for banks and holding companies on the CSE.',
  },
  { term: 'ROE', meaning: 'Return on equity: last 12 months profit / shareholders’ equity. How well the company turns its money into profit; 15%+ is generally good.' },
  {
    term: 'Profit growth',
    meaning: 'Profit of the last 12 months compared with the 12 months before (from reports we read ourselves: this financial year so far against the same months last year).',
  },
  {
    term: 'Dividend yield',
    meaning: 'Dividends paid over the last year / today’s price. 5% means Rs 5 a year in cash for every Rs 100 invested. A very high yield can mean the price fell for a reason.',
  },
  { term: 'Beta', meaning: 'How much the share swings compared with the ASPI. 1 = same as the market, above 1 = bigger swings, below 1 = calmer.' },
  { term: 'From 52-week high', meaning: 'How far the price is below its highest price of the last 12 months.' },
  { term: 'Turnover (this year)', meaning: 'Rupee value traded this year. Low turnover means the share can be hard to buy or sell without moving the price.' },
];
