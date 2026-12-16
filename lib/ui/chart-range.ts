// Filters for the full-screen chart views: a time range (1 month up to everything), plus the small sums a chart has to
// redo for the range it shows (a % return that starts again at 0, a running total that starts again from nothing),
// and where a finger is along a chart when the full view is turned sideways.

export type RangeKey = '1M' | '3M' | '6M' | '1Y' | '3Y' | 'All';

export const RANGE_DAYS: Record<Exclude<RangeKey, 'All'>, number> = { '1M': 30, '3M': 91, '6M': 182, '1Y': 365, '3Y': 1095 };
const RANGE_ORDER: RangeKey[] = ['1M', '3M', '6M', '1Y', '3Y', 'All'];
const DAY_MS = 86_400_000;

// 'YYYY-MM-DD' (or a longer ISO time) as days since 1970, or null when it isn't a date.
function dayNumber(date: string): number | null {
  const time = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(time) ? Math.round(time / DAY_MS) : null;
}

// The ranges worth offering for these dates: each one shorter than the history, then All. A chart with less than a
// month of history offers only All.
export function rangeOptions(dates: string[]): RangeKey[] {
  if (dates.length < 2) return ['All'];
  const first = dayNumber(dates[0]);
  const last = dayNumber(dates[dates.length - 1]);
  if (first === null || last === null) return ['All'];
  const span = last - first;
  return RANGE_ORDER.filter((key) => key === 'All' || RANGE_DAYS[key] < span);
}

// The items from the start of the range to the end. Dates must run oldest first. At least two are always kept, so a
// line can still be drawn.
export function filterByRange<T>(items: T[], dateOf: (item: T) => string, range: RangeKey): T[] {
  if (range === 'All' || items.length <= 2) return items;
  const last = dayNumber(dateOf(items[items.length - 1]));
  if (last === null) return items;
  const start = last - RANGE_DAYS[range];
  const kept = items.filter((item) => {
    const day = dayNumber(dateOf(item));
    return day === null || day >= start;
  });
  return kept.length >= 2 ? kept : items.slice(-2);
}

// Cumulative % returns (each since the same starting day) restated as returns since the first value shown, so a line
// starts at 0% at the start of the chosen range. Gaps (null) stay gaps.
export function rebaseReturns(values: (number | null)[]): (number | null)[] {
  const base = values.find((value): value is number => value !== null && Number.isFinite(value));
  if (base === undefined || base <= -100) return values;
  return values.map((value) => (value === null ? null : ((1 + value / 100) / (1 + base / 100) - 1) * 100));
}

// Running total of daily values, counted from the first value shown. Gaps add nothing but stay gaps.
export function runningTotal(values: (number | null)[]): (number | null)[] {
  let total = 0;
  return values.map((value) => {
    if (value === null || !Number.isFinite(value)) return null;
    total += value;
    return total;
  });
}

// How far along the chart's width (0 = left end, 1 = right end) a pointer is. box: the chart's box on the screen
// (getBoundingClientRect). When the full view is turned a quarter turn clockwise on an upright phone, the chart's
// left-to-right runs down the screen, so the share is read from the pointer's height.
export function pointerShare(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }, turned: boolean): number {
  const share = turned ? (clientY - box.top) / Math.max(box.height, 1) : (clientX - box.left) / Math.max(box.width, 1);
  return Math.max(0, Math.min(1, share));
}

// The index nearest a share of the width, for a chart of `count` evenly spaced points.
export function indexAtShare(share: number, count: number): number {
  return Math.max(0, Math.min(count - 1, Math.round(share * (count - 1))));
}

// Splits `total` px between panels in proportion to their usual heights, never below `min` each.
export function scaleHeights(usual: number[], total: number, min = 40): number[] {
  const sum = usual.reduce((acc, value) => acc + value, 0) || 1;
  return usual.map((value) => Math.max(min, Math.floor((value / sum) * total)));
}
