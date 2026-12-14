// Shared axis helpers for the hand-drawn SVG charts, so every chart shows its dates and its values the same way.
import { shortDate } from '@/lib/market/overview';

// Evenly spaced point indexes for the date axis: always the first and the last, plus a few in between when there is room.
// About 110px per label keeps "14 Dec 2026" from running into its neighbour.
export function dateTickIndexes(length: number, plotWidth: number): number[] {
  if (length < 1) return [];
  if (length === 1) return [0];
  const count = Math.max(2, Math.min(5, Math.floor(plotWidth / 110) + 1, length));
  const indexes: number[] = [];
  for (let step = 0; step < count; step += 1) {
    const index = Math.round((step * (length - 1)) / (count - 1));
    if (!indexes.includes(index)) indexes.push(index);
  }
  return indexes;
}

// "14 Dec", or "14 Dec 2026" when the chart spans more than one year, so the year is never in doubt.
export function axisDate(date: string, first: string, last: string): string {
  const withYear = first.slice(0, 4) !== last.slice(0, 4);
  return shortDate(date, withYear);
}

// Text anchor for a date label: the first hugs the left edge, the last the right, the rest sit centred on their tick.
export function tickAnchor(position: number, count: number): 'start' | 'middle' | 'end' {
  if (position === 0) return 'start';
  if (position === count - 1) return 'end';
  return 'middle';
}

// A value for the price axis, with enough decimals that neighbouring ticks never read the same.
export function axisNumber(value: number, range: number): string {
  const digits = range >= 50 ? 0 : range >= 0.5 ? 2 : 3;
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
