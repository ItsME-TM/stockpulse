// Yahoo Finance adapter for world prices (futures and currencies). No API key; this is the public chart
// endpoint the Yahoo website uses. Everything that touches it lives in this file.
import { politeFetch } from '@/lib/scraping/fetcher';

const YAHOO_CHART_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/';

export interface DailyClose {
  date: string; // YYYY-MM-DD on the exchange
  close: number;
}

// Unix seconds + the exchange's UTC offset -> the trading date as the exchange sees it.
function exchangeDate(unixSeconds: number, gmtOffsetSeconds: number): string {
  return new Date((unixSeconds + gmtOffsetSeconds) * 1000).toISOString().slice(0, 10);
}

// Pure parser, kept separate so tests can feed it a saved reply.
export function parseChartReply(json: any): DailyClose[] {
  const result = json?.chart?.result?.[0];
  const timestamps: number[] = result?.timestamp ?? [];
  const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close ?? [];
  const gmtOffset = Number(result?.meta?.gmtoffset ?? 0);

  const byDate = new Map<string, number>();
  timestamps.forEach((timestamp, index) => {
    const close = closes[index];
    if (close === null || close === undefined || !Number.isFinite(close)) return;
    byDate.set(exchangeDate(timestamp, gmtOffset), close); // a later point on the same date wins
  });
  return Array.from(byDate, ([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
}

// range: Yahoo range string such as '3mo' or '1y'.
export async function fetchDailyCloses(symbol: string, range = '3mo'): Promise<DailyClose[]> {
  const url = `${YAHOO_CHART_URL}${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const response = await politeFetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Yahoo ${symbol} -> ${response.status}`);
  return parseChartReply(await response.json());
}
