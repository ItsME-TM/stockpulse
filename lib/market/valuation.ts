// Is the market cheap or expensive? Two plain checks. Pure.
// 1. The market P/E against its own saved history (a percentile).
// 2. The market's earnings yield (100 / P/E) against the T-bill rate: what shares earn for you vs a risk-free bill.
import { formatNumber } from '@/lib/db/queries';

export interface MarketDayValues {
  date: string;
  pe: number | null;
  pbv: number | null;
  dividendYieldPct: number | null;
}

export type ValuationLevel = 'cheap' | 'middle' | 'expensive' | 'unknown';

export interface MarketValuation {
  date: string | null;
  pe: number | null;
  pbv: number | null;
  dividendYieldPct: number | null;
  earningsYieldPct: number | null;
  premiumPts: number | null; // earnings yield - T-bill rate
  percentile: number | null; // where today's P/E sits in the saved history (0 = cheapest seen)
  historyDays: number;
  level: ValuationLevel;
  sentences: string[];
}

export const MIN_HISTORY_DAYS = 60;
const CHEAP_PERCENTILE = 25;
const EXPENSIVE_PERCENTILE = 75;
const WELL_PAID_PREMIUM = 3;

export function percentileOf(value: number, history: number[]): number {
  const below = history.filter((past) => past < value).length;
  const equal = history.filter((past) => past === value).length;
  return ((below + equal / 2) / history.length) * 100;
}

export function marketValuation(days: MarketDayValues[], tbillPct: number | null): MarketValuation {
  const withPe = days.filter((day) => day.pe !== null && day.pe > 0).sort((a, b) => a.date.localeCompare(b.date));
  const latest = withPe.at(-1) ?? null;
  const pe = latest?.pe ?? null;
  const earningsYieldPct = pe ? 100 / pe : null;
  const premiumPts = earningsYieldPct !== null && tbillPct !== null ? earningsYieldPct - tbillPct : null;
  const percentile = pe && withPe.length >= MIN_HISTORY_DAYS ? percentileOf(pe, withPe.map((day) => day.pe as number)) : null;

  let level: ValuationLevel = 'unknown';
  if (percentile !== null) {
    level = 'middle';
    if (percentile <= CHEAP_PERCENTILE) level = 'cheap';
    if (percentile >= EXPENSIVE_PERCENTILE) level = 'expensive';
  }

  const sentences: string[] = [];
  if (pe === null) {
    sentences.push('No market P/E saved yet: it comes from the market-data job after each close.');
  } else {
    if (percentile === null) {
      sentences.push(`Market P/E ${formatNumber(pe, 1)}. Comparing it with its own history needs ${MIN_HISTORY_DAYS} saved days (${withPe.length} so far).`);
    } else {
      const where = { cheap: 'cheap', middle: 'around the middle', expensive: 'expensive', unknown: '' }[level];
      sentences.push(`Market P/E ${formatNumber(pe, 1)}: ${where} for the last ${withPe.length} trading days (cheaper than ${formatNumber(100 - percentile, 0)}% of them).`);
    }
    if (premiumPts !== null && earningsYieldPct !== null) {
      let meaning = 'shares are well paid for their extra risk';
      if (premiumPts < WELL_PAID_PREMIUM) meaning = 'shares earn only a little more than a risk-free T-bill';
      if (premiumPts < 0) meaning = 'a risk-free T-bill pays more than the market earns: be choosy';
      sentences.push(`The market earns ${formatNumber(earningsYieldPct, 1)}% a year on its price vs ${formatNumber(tbillPct ?? 0, 1)}% for T-bills (${premiumPts >= 0 ? '+' : ''}${formatNumber(premiumPts, 1)} points): ${meaning}.`);
    } else {
      sentences.push('Set your T-bill rate on the Performance page to compare the market with T-bills.');
    }
  }
  if (level === 'cheap' && (premiumPts ?? 0) >= WELL_PAID_PREMIUM) sentences.push('Both checks point the same way: a good time to keep adding steadily.');
  if (level === 'expensive' && premiumPts !== null && premiumPts < WELL_PAID_PREMIUM) sentences.push('Both checks say expensive: no need to rush; keep some money in T-bills or FDs.');

  return {
    date: latest?.date ?? null,
    pe,
    pbv: latest?.pbv ?? null,
    dividendYieldPct: latest?.dividendYieldPct ?? null,
    earningsYieldPct,
    premiumPts,
    percentile,
    historyDays: withPe.length,
    level,
    sentences,
  };
}
