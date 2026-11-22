// CSE adapter. cse.lk has no official API; these are the undocumented endpoints the website uses.
// Everything that touches them lives in this file, so when CSE changes something we fix it here only.
import { politeFetch } from '@/lib/scraping/fetcher';
import { todaySLT } from '@/lib/dates';

const CSE_BASE_URL = 'https://www.cse.lk/api/';
const CSE_HEADERS = {
  'Content-Type': 'application/x-www-form-urlencoded',
  Origin: 'https://www.cse.lk',
  Referer: 'https://www.cse.lk/',
  Accept: 'application/json, text/plain, */*',
};

export interface CseSecurity {
  id: number;
  symbol: string;
  name: string;
}

export interface CseDailyTrade {
  stockId: number | null;
  tradeDate: string | null; // YYYY-MM-DD (SLT) of the last trade, so weekend runs keep Friday's date
  symbol: string;
  name: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  turnover: number | null;
  trades: number | null;
}

export interface CseIndexPoint {
  indexCode: 'ASPI' | 'SPSL20';
  tradeDate: string | null; // YYYY-MM-DD (SLT) from CSE's timestamp
  value: number;
  changePct: number | null;
  turnover: number | null;
}

export interface CsePricePoint {
  date: string; // YYYY-MM-DD
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volume: number | null;
}

export interface CseAnnouncement {
  title: string;
  url: string;
  publishedAt: string | null;
  symbol: string | null;
  category: string | null;
}

type Json = Record<string, unknown>;

export async function csePost(endpoint: string, params: Record<string, string> = {}): Promise<unknown> {
  const response = await politeFetch(CSE_BASE_URL + endpoint, {
    method: 'POST',
    headers: CSE_HEADERS,
    body: new URLSearchParams(params).toString(),
  });
  if (!response.ok) throw new Error(`CSE ${endpoint} -> ${response.status}`);
  return response.json();
}

// A few CSE endpoints (allSecurityCode) only accept GET and answer 405 to POST.
export async function cseGet(endpoint: string): Promise<unknown> {
  const response = await politeFetch(CSE_BASE_URL + endpoint, {
    method: 'GET',
    headers: CSE_HEADERS,
  });
  if (!response.ok) throw new Error(`CSE ${endpoint} -> ${response.status}`);
  return response.json();
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

// CSE timestamps are epoch milliseconds. Convert in Sri Lanka time: in UTC a Colombo-midnight
// timestamp falls on the previous day.
function toSltDate(value: unknown): string | null {
  const milliseconds = toNumber(value);
  if (milliseconds === null || milliseconds <= 0) return null;
  return todaySLT(new Date(milliseconds));
}

function pick(record: Json, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
}

// CSE wraps lists under varying keys (reqTradeSummery, reqTopGainers ...). Take the first array found.
export function firstArray(json: unknown): Json[] {
  if (Array.isArray(json)) return json as Json[];
  if (json && typeof json === 'object') {
    for (const value of Object.values(json as Json)) {
      if (Array.isArray(value)) return value as Json[];
    }
  }
  return [];
}

export async function fetchAllSecurities(): Promise<CseSecurity[]> {
  const json = await cseGet('allSecurityCode');
  return firstArray(json)
    .map((row) => ({
      id: Number(pick(row, ['id', 'securityId', 'stockId'])),
      symbol: String(pick(row, ['symbol', 'securityCode']) ?? ''),
      name: String(pick(row, ['name', 'securityName', 'companyName']) ?? ''),
    }))
    .filter((security) => Number.isFinite(security.id) && security.symbol);
}

// End-of-day snapshot of every traded security.
export async function fetchTradeSummary(): Promise<CseDailyTrade[]> {
  const json = await csePost('tradeSummary');
  return firstArray(json).map((row) => ({
    stockId: toNumber(pick(row, ['id', 'securityId', 'stockId'])),
    tradeDate: toSltDate(pick(row, ['lastTradedTime'])),
    symbol: String(pick(row, ['symbol']) ?? ''),
    name: String(pick(row, ['name']) ?? ''),
    open: toNumber(pick(row, ['open', 'openPrice'])),
    high: toNumber(pick(row, ['high', 'highPrice'])),
    low: toNumber(pick(row, ['low', 'lowPrice'])),
    close: toNumber(pick(row, ['price', 'lastTradedPrice', 'close'])),
    volume: toNumber(pick(row, ['sharevolume', 'shareVolume', 'volume'])),
    turnover: toNumber(pick(row, ['turnover'])),
    trades: toNumber(pick(row, ['tradevolume', 'trades', 'tradeVolume'])),
  }));
}

async function fetchIndex(endpoint: string, indexCode: CseIndexPoint['indexCode']): Promise<CseIndexPoint | null> {
  const json = (await csePost(endpoint)) as Json;
  const value = toNumber(pick(json, ['value', 'indexValue', 'last']));
  if (value === null) return null;
  return {
    indexCode,
    tradeDate: toSltDate(pick(json, ['timestamp'])),
    value,
    changePct: toNumber(pick(json, ['percentage', 'changePercentage', 'percentageChange'])),
    turnover: toNumber(pick(json, ['turnover'])),
  };
}

export async function fetchIndices(): Promise<CseIndexPoint[]> {
  const results = await Promise.allSettled([fetchIndex('aspiData', 'ASPI'), fetchIndex('snpData', 'SPSL20')]);
  const points: CseIndexPoint[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value) points.push(result.value);
  }
  return points;
}

// Price history for one stock. period: 1 = 1 day ... 5 = 1 year (CSE website convention).
export async function fetchPriceHistory(stockId: number, period = 5): Promise<CsePricePoint[]> {
  const json = (await csePost('companyChartDataByStock', { stockId: String(stockId), period: String(period) })) as Json;
  return firstArray(json)
    .map((row) => {
      const timestamp = toNumber(pick(row, ['t', 'date', 'tradeDate']));
      const close = toNumber(pick(row, ['p', 'close', 'price']));
      if (timestamp === null || close === null) return null;
      return {
        date: todaySLT(new Date(timestamp)),
        open: toNumber(pick(row, ['o', 'open'])),
        high: toNumber(pick(row, ['h', 'high'])),
        low: toNumber(pick(row, ['l', 'low'])),
        close,
        volume: toNumber(pick(row, ['q', 'v', 'volume'])),
      };
    })
    .filter((point): point is CsePricePoint => point !== null);
}

export interface CseCompanySummary {
  marketCap: number | null;
  high52w: number | null;
  low52w: number | null;
}

export async function fetchCompanySummary(symbol: string): Promise<CseCompanySummary> {
  const json = (await csePost('companyInfoSummery', { symbol })) as Json;
  const info = (json.reqSymbolInfo as Json | undefined) ?? json;
  return {
    marketCap: toNumber(pick(info, ['marketCap'])),
    high52w: toNumber(pick(info, ['hiTrade52w', 'high52', 'wtdHiPrice'])),
    low52w: toNumber(pick(info, ['lowTrade52w', 'low52', 'wtdLowPrice'])),
  };
}

const ANNOUNCEMENT_ENDPOINTS = ['approvedAnnouncement', 'getFinancialAnnouncement'];
const CSE_FILE_BASE_URL = 'https://cdn.cse.lk/';

// Official company disclosures: earnings, dividends, rights issues, director dealings.
export async function fetchAnnouncements(): Promise<CseAnnouncement[]> {
  const announcements: CseAnnouncement[] = [];
  for (const endpoint of ANNOUNCEMENT_ENDPOINTS) {
    try {
      const json = await csePost(endpoint);
      for (const row of firstArray(json)) {
        const title = String(pick(row, ['title', 'announcementTitle', 'fileText', 'remarks']) ?? '').trim();
        const path = String(pick(row, ['path', 'fileName', 'url', 'link']) ?? '');
        if (!title) continue;
        const publishedMs = toNumber(pick(row, ['dateOfAnnouncement', 'uploadedDate', 'date', 'createdDate']));
        const url = path.startsWith('http') ? path : path ? CSE_FILE_BASE_URL + path.replace(/^\//, '') : 'https://www.cse.lk/pages/company-profile';
        announcements.push({
          title,
          url,
          publishedAt: publishedMs ? new Date(publishedMs).toISOString() : null,
          symbol: (pick(row, ['symbol', 'securityCode']) as string | undefined) ?? null,
          category: (pick(row, ['category', 'announcementCategory']) as string | undefined) ?? null,
        });
      }
    } catch {
      // One failing endpoint must not stop the others; source health shows it in /admin.
    }
  }
  return announcements;
}
