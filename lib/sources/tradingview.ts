// TradingView screener: valuation ratios for every CSE stock in one request.
// This is the endpoint TradingView's own screener page uses. It is not an official API, so it can change or refuse us;
// the quarterly-report reader and the CSE stats job stay as fallbacks.
import { politeFetch } from '@/lib/scraping/fetcher';

const SCAN_URL = 'https://scanner.tradingview.com/srilanka/scan';
const MAX_ROWS = 600; // the CSE lists about 300 securities
const CSE_PREFIX = 'CSELK:';

// Our column name -> TradingView field. The order here is the order of values in each reply row.
const FIELDS = {
  price: 'close',
  change_pct: 'change',
  volume: 'volume',
  avg_volume_30d: 'average_volume_30d_calc',
  market_cap: 'market_cap_basic',
  pe: 'price_earnings_ttm',
  pbv: 'price_book_ratio',
  ps: 'price_sales_ratio',
  eps_ttm: 'earnings_per_share_basic_ttm',
  book_value_per_share: 'book_value_per_share_fq',
  dividend_yield_pct: 'dividends_yield_current',
  dividend_per_share: 'dividends_per_share_fq',
  roe_pct: 'return_on_equity',
  roa_pct: 'return_on_assets',
  net_margin_pct: 'net_margin_ttm',
  debt_to_equity: 'debt_to_equity',
  revenue_ttm: 'total_revenue_ttm',
  net_income_ttm: 'net_income_ttm',
  revenue_growth_pct: 'total_revenue_yoy_growth_ttm',
  profit_growth_pct: 'net_income_yoy_growth_ttm',
  high_52w: 'price_52_week_high',
  low_52w: 'price_52_week_low',
  beta_1y: 'beta_1_year',
} as const;

export type RatioField = keyof typeof FIELDS;
const RATIO_FIELDS = Object.keys(FIELDS) as RatioField[];
const CURRENCY_FIELD = 'fundamental_currency_code';

export type TradingViewRatios = Record<RatioField, number | null> & { symbol: string; currency: string | null };

function toNumber(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  return Number.isFinite(value) ? value : null;
}

// Pure: scan reply -> one entry per CSE symbol ('JKH.N0000').
export function ratiosFromScanReply(json: unknown): TradingViewRatios[] {
  const rows = (json as { data?: unknown })?.data;
  if (!Array.isArray(rows)) return [];

  const results: TradingViewRatios[] = [];
  for (const row of rows) {
    const ticker = String(row?.s ?? '');
    const values = row?.d;
    if (!ticker.startsWith(CSE_PREFIX) || !Array.isArray(values)) continue;

    const entry = { symbol: ticker.slice(CSE_PREFIX.length) } as TradingViewRatios;
    RATIO_FIELDS.forEach((field, index) => {
      entry[field] = toNumber(values[index]);
    });
    const currency = values[RATIO_FIELDS.length];
    entry.currency = typeof currency === 'string' && currency ? currency : null;
    results.push(entry);
  }
  return results;
}

export async function fetchTradingViewRatios(): Promise<TradingViewRatios[]> {
  const body = {
    columns: [...RATIO_FIELDS.map((field) => FIELDS[field]), CURRENCY_FIELD],
    range: [0, MAX_ROWS],
  };
  const response = await politeFetch(SCAN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`TradingView scan -> ${response.status}`);
  return ratiosFromScanReply(await response.json());
}
