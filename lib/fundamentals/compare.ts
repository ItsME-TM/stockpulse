// Two stocks side by side: key numbers, returns over the same periods, and both prices on one % chart. Pure.
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { ScreenerRow } from './screener';

export const RETURN_PERIODS = [
  { label: '1 month', tradingDays: 21 },
  { label: '3 months', tradingDays: 63 },
  { label: '1 year', tradingDays: 250 },
];

export interface CompareLine {
  label: string;
  a: string;
  b: string;
  hint: string;
}

function times(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}x`;
}

function percentText(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}%`;
}

function billions(value: number | null): string {
  return value === null ? '-' : `Rs ${formatNumber(value / 1e9, 1)} bn`;
}

const LINES: { label: string; hint: string; value: (row: ScreenerRow) => string }[] = [
  { label: 'Price', hint: 'Last close', value: (row) => (row.price === null ? '-' : `Rs ${formatNumber(row.price)}`) },
  { label: 'Market cap', hint: 'What the market says the whole company is worth', value: (row) => billions(row.marketCap) },
  { label: 'P/E', hint: 'Price ÷ last 12 months earnings per share: lower = cheaper for its profit', value: (row) => times(row.pe) },
  { label: 'P/BV', hint: 'Price ÷ book value per share: below 1 = priced under its net assets', value: (row) => times(row.pbv) },
  { label: 'ROE', hint: 'Profit ÷ shareholders’ money: how hard the company makes its capital work', value: (row) => percentText(row.roePct) },
  { label: 'Profit growth', hint: 'This year so far vs the same period last year', value: (row) => percentText(row.profitGrowthPct) },
  { label: 'Dividend yield', hint: 'Dividends of the last year ÷ price', value: (row) => percentText(row.dividendYieldPct) },
  { label: 'Debt / equity', hint: 'Borrowing compared with shareholders’ money', value: (row) => times(row.debtToEquity) },
  { label: 'Beta', hint: 'How much it tends to move when the ASPI moves 1%', value: (row) => (row.betaAspi === null ? '-' : formatNumber(row.betaAspi, 2)) },
  { label: 'From 52-week high', hint: 'How far below its best price of the year', value: (row) => percentText(row.fromHighPct) },
];

export function compareLines(a: ScreenerRow, b: ScreenerRow): CompareLine[] {
  return LINES.map((line) => ({ label: line.label, hint: line.hint, a: line.value(a), b: line.value(b) }));
}

// % change over the last N trading days of a sorted [date, close] series.
export function returnOver(series: [string, number][], tradingDays: number): number | null {
  if (series.length <= tradingDays) return null;
  const now = series[series.length - 1][1];
  const before = series[series.length - 1 - tradingDays][1];
  if (before <= 0) return null;
  return (now / before - 1) * 100;
}

export function returnLines(seriesA: [string, number][], seriesB: [string, number][], aspi: [string, number][]): { label: string; a: string; b: string; aspi: string }[] {
  return RETURN_PERIODS.map((period) => ({
    label: period.label,
    a: formatPercent(returnOver(seriesA, period.tradingDays)),
    b: formatPercent(returnOver(seriesB, period.tradingDays)),
    aspi: formatPercent(returnOver(aspi, period.tradingDays)),
  }));
}

export interface IndexedPoint {
  date: string;
  aPct: number;
  bPct: number;
  aspiPct: number | null;
}

// Both stocks (and the ASPI) as % change from the first day they both have a price.
export function indexedSeries(seriesA: [string, number][], seriesB: [string, number][], aspi: [string, number][]): IndexedPoint[] {
  const closesB = new Map(seriesB);
  const aspiByDate = new Map(aspi);
  const shared = seriesA.filter(([date]) => closesB.has(date));
  if (shared.length < 2) return [];
  const [firstDate, firstA] = shared[0];
  const firstB = closesB.get(firstDate) as number;
  const firstAspi = aspiByDate.get(firstDate) ?? null;
  return shared.map(([date, closeA]) => {
    const aspiNow = aspiByDate.get(date);
    return {
      date,
      aPct: (closeA / firstA - 1) * 100,
      bPct: ((closesB.get(date) as number) / firstB - 1) * 100,
      aspiPct: firstAspi && aspiNow ? (aspiNow / firstAspi - 1) * 100 : null,
    };
  });
}
