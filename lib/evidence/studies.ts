// "What happened next": after each kind of event, how did the stock do against the ASPI? Pure.
// Entry is the close of the first trading day AFTER the event date (the news is out by then, so no hindsight).
import { formatNumber } from '@/lib/db/queries';

export type EventKind =
  | 'director_buy'
  | 'director_sell'
  | 'results_strong'
  | 'results_weak'
  | 'volume_spike'
  | 'accumulation'
  | 'breakout'
  | 'large_trades'
  | 'holder_raise' // any top-20 holder raised their stake by 1+ point (or came in with 2%+), from the quarterly lists
  | 'whale_buy'; // an investor on your Whales list entered or raised their stake

export interface StockEvent {
  stockId: number;
  date: string; // YYYY-MM-DD the event became public
  kind: EventKind;
}

export const HORIZONS = [
  { days: 21, label: '1 month' },
  { days: 63, label: '3 months' },
];

export const KIND_LABELS: Record<EventKind, string> = {
  director_buy: 'Directors bought (Rs 1 mn+ net)',
  director_sell: 'Directors sold (Rs 1 mn+ net)',
  results_strong: 'Strong results (profit up 20%+)',
  results_weak: 'Weak results (profit down 20%+)',
  volume_spike: 'Volume spike',
  accumulation: 'Steady buying pattern',
  breakout: 'Price breakout',
  large_trades: 'Unusually large trades',
  holder_raise: 'A big holder raised their stake (top-20 list)',
  whale_buy: 'An investor you follow bought in (top-20 list)',
};

// Short phrase for sentences: "after directors bought".
const KIND_PHRASES: Record<EventKind, string> = {
  director_buy: 'after directors bought',
  director_sell: 'after directors sold',
  results_strong: 'after strong results',
  results_weak: 'after weak results',
  volume_spike: 'after a volume spike',
  accumulation: 'after a steady buying pattern',
  breakout: 'after a price breakout',
  large_trades: 'after unusually large trades',
  holder_raise: 'after a big holder raised their stake',
  whale_buy: 'after an investor you follow bought in',
};

// The idea list's sign keys that have a matching study.
export const SIGN_TO_KIND: Record<string, EventKind> = {
  director_buy: 'director_buy',
  results_strong: 'results_strong',
};

export interface StudyRow {
  kind: EventKind;
  horizonDays: number;
  cases: number;
  avgExcessPct: number | null;
  medianExcessPct: number | null;
  beatMarketPct: number | null;
  avgReturnPct: number | null;
}

export const MIN_CASES = 8; // fewer cases than this prove nothing

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// Index of the first date in a sorted list that is after the given date.
function firstIndexAfter(dates: string[], date: string): number {
  let low = 0;
  let high = dates.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (dates[middle] <= date) low = middle + 1;
    else high = middle;
  }
  return low;
}

interface Series {
  dates: string[];
  values: number[];
}

function toSeries(points: [string, number][]): Series {
  return { dates: points.map(([date]) => date), values: points.map(([, value]) => value) };
}

// Stock and ASPI return from the entry day over N trading days of the stock's own history.
function outcome(stock: Series, aspi: Series, eventDate: string, horizon: number): { returnPct: number; excessPct: number } | null {
  const entry = firstIndexAfter(stock.dates, eventDate);
  const exit = entry + horizon;
  if (exit >= stock.dates.length || stock.values[entry] <= 0) return null;
  const aspiEntry = firstIndexAfter(aspi.dates, stock.dates[entry]) - 1;
  const aspiExit = firstIndexAfter(aspi.dates, stock.dates[exit]) - 1;
  if (aspiEntry < 0 || aspiExit < 0 || aspi.values[aspiEntry] <= 0) return null;
  const returnPct = (stock.values[exit] / stock.values[entry] - 1) * 100;
  const aspiPct = (aspi.values[aspiExit] / aspi.values[aspiEntry] - 1) * 100;
  return { returnPct, excessPct: returnPct - aspiPct };
}

export function runStudies(events: StockEvent[], closes: Map<number, [string, number][]>, aspiPoints: [string, number][]): StudyRow[] {
  const aspi = toSeries(aspiPoints);
  const seriesByStock = new Map<number, Series>();
  for (const [stockId, points] of closes) seriesByStock.set(stockId, toSeries(points));

  // One event per stock, kind and month: three announcements about the same purchase are one case.
  const seen = new Set<string>();
  const unique = events.filter((event) => {
    const key = `${event.stockId}|${event.kind}|${event.date.slice(0, 7)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const rows: StudyRow[] = [];
  const kinds = Array.from(new Set(unique.map((event) => event.kind)));
  for (const kind of kinds) {
    for (const horizon of HORIZONS) {
      const returns: number[] = [];
      const excess: number[] = [];
      for (const event of unique.filter((candidate) => candidate.kind === kind)) {
        const series = seriesByStock.get(event.stockId);
        if (!series) continue;
        const result = outcome(series, aspi, event.date, horizon.days);
        if (!result) continue;
        returns.push(result.returnPct);
        excess.push(result.excessPct);
      }
      rows.push({
        kind,
        horizonDays: horizon.days,
        cases: excess.length,
        avgExcessPct: average(excess),
        medianExcessPct: median(excess),
        beatMarketPct: excess.length > 0 ? (excess.filter((value) => value > 0).length / excess.length) * 100 : null,
        avgReturnPct: average(returns),
      });
    }
  }
  return rows;
}

// "Historically on the CSE, after directors bought: +3.1% vs the ASPI over 3 months, beat it in 62% of 41 cases."
export function evidenceSentence(row: StudyRow): string | null {
  if (row.cases < MIN_CASES || row.medianExcessPct === null || row.beatMarketPct === null) return null;
  const horizon = HORIZONS.find((candidate) => candidate.days === row.horizonDays)?.label ?? `${row.horizonDays} days`;
  const sign = row.medianExcessPct >= 0 ? '+' : '';
  return `On the CSE ${KIND_PHRASES[row.kind]}: typical ${sign}${formatNumber(row.medianExcessPct, 1)}% vs the ASPI over ${horizon}, beat it in ${formatNumber(row.beatMarketPct, 0)}% of ${row.cases} cases`;
}

// Plain verdict for the evidence table.
export function studyVerdict(row: StudyRow): string {
  if (row.cases < MIN_CASES || row.medianExcessPct === null || row.beatMarketPct === null) return 'Too few cases yet';
  if (row.medianExcessPct >= 1 && row.beatMarketPct >= 55) return 'Has tended to beat the market';
  if (row.medianExcessPct <= -1 && row.beatMarketPct <= 45) return 'Has tended to lag the market';
  return 'No clear edge';
}
