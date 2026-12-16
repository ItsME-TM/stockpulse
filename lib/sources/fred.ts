// FRED (St. Louis Fed) adapter for monthly world prices that Yahoo no longer quotes. No API key: this is the public
// CSV download behind every FRED chart. Everything that touches it lives in this file.
import { politeFetch } from '@/lib/scraping/fetcher';
import { DailyClose } from './yahoo';

const FRED_CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=';

// Pure parser, kept separate so tests can feed it a saved reply. Lines look like "2026-11-01,112.35";
// a month with no value yet is "." or empty. Dates are the first day of the month the average covers.
export function parseFredCsv(csv: string): DailyClose[] {
  const points: DailyClose[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const [date, raw] = line.split(',');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) continue; // header row and blank lines
    const close = Number(raw);
    if (raw === undefined || raw.trim() === '' || raw.trim() === '.' || !Number.isFinite(close)) continue;
    points.push({ date: date.trim(), close });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}

// Every monthly value on or after `fromDate` (YYYY-MM-DD).
export async function fetchFredMonthly(series: string, fromDate: string): Promise<DailyClose[]> {
  const response = await politeFetch(`${FRED_CSV_URL}${encodeURIComponent(series)}`, { headers: { Accept: 'text/csv' } });
  if (!response.ok) throw new Error(`FRED ${series} -> ${response.status}`);
  return parseFredCsv(await response.text()).filter((point) => point.date >= fromDate);
}
