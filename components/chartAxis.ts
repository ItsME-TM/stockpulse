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

// A value scale with round numbers: the data range widened to the nearest whole steps, and a labelled tick at each step.
// maxTicks caps the labels (a short chart gets fewer, so they never crowd). A flat line still gets a small range around it.
// inside = true keeps the range as given (a fixed 0-100% panel, or a small card whose line should fill its height) and
// puts the round ticks inside it.
export interface NiceScale {
  low: number;
  high: number;
  step: number;
  ticks: number[];
}

const STEP_FACTORS = [1, 2, 2.5, 5, 10];

function niceStep(raw: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return (STEP_FACTORS.find((factor) => factor * magnitude >= raw - 1e-12) ?? 10) * magnitude;
}

// Decimals a step needs so every tick reads exactly (2.5 -> 1, 0.25 -> 2, 500 -> 0).
export function stepDecimals(step: number): number {
  for (let digits = 0; digits <= 6; digits += 1) {
    const scaled = step * 10 ** digits;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * Math.max(1, scaled)) return digits;
  }
  return 6;
}

export function niceScale(low: number, high: number, maxTicks = 5, inside = false): NiceScale {
  const fixed = inside;
  let from = Math.min(low, high);
  let to = Math.max(low, high);
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    from = 0;
    to = 1;
  }
  if (to - from < 1e-12) {
    const pad = Math.abs(from) * 0.01 || 1;
    from -= pad;
    to += pad;
  }
  const most = Math.max(2, Math.floor(maxTicks));
  // Start from a step finer than needed and take the first one whose ticks fit: the finest round scale that fits.
  let step = niceStep((to - from) / (most + 1));
  for (let tries = 0; tries < 12; tries += 1) {
    const first = fixed ? Math.ceil(from / step - 1e-9) : Math.floor(from / step + 1e-9);
    const last = fixed ? Math.floor(to / step + 1e-9) : Math.ceil(to / step - 1e-9);
    if (last - first + 1 <= most) {
      const digits = stepDecimals(step);
      const ticks: number[] = [];
      for (let index = first; index <= last; index += 1) ticks.push(Number((index * step).toFixed(digits)) + 0);
      if (fixed) return { low: from, high: to, step, ticks };
      return { low: ticks[0], high: ticks[ticks.length - 1], step, ticks };
    }
    step = niceStep(step * 1.01);
  }
  return { low: from, high: to, step: to - from, ticks: [from, to] };
}

// How many value labels fit a plot of this height: about one per 32px, at least 2, at most 6.
export function tickCountFor(plotHeight: number, spacing = 32): number {
  return Math.max(2, Math.min(6, Math.floor(plotHeight / spacing) + 1));
}

// A tick label with exactly the decimals the step needs, so neighbouring ticks never read the same.
export function tickNumber(value: number, step: number): string {
  const digits = stepDecimals(step);
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Rupee tick labels in one unit for the whole axis (Rs 500k, Rs 1.5 mn, Rs 2 bn), chosen by the biggest tick.
export function rupeeTick(value: number, step: number, biggest: number): string {
  const top = Math.max(Math.abs(biggest), step);
  const [divisor, unit] = top >= 1e9 ? [1e9, ' bn'] : top >= 1e6 ? [1e6, ' mn'] : top >= 1e3 ? [1e3, 'k'] : [1, ''];
  if (value === 0) return 'Rs 0';
  const sign = value < 0 ? '-' : '';
  const digits = stepDecimals(step / divisor);
  const amount = (Math.abs(value) / divisor).toLocaleString('en-US', { maximumFractionDigits: digits });
  return `${sign}Rs ${amount}${unit}`;
}
