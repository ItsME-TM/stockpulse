// Fair returns for judging signals (pure). A share price falls on two occasions that cost the holder nothing:
// a split / bonus issue (more shares, lower price) and the XD day (the dividend leaves the price and comes as cash).
// These helpers undo both, and measure every stock over the same trading days as the ASPI.
import { adjustmentFactors, ShareAction } from '@/lib/actions/actions';

export type DatedPrices = [string, number][]; // [date, price], oldest first

export interface XdDividend {
  xdDate: string;
  amountPerShare: number; // Rs, before tax
}

// Prices with splits undone and each dividend reinvested on its XD day. The first price stays in today's share terms;
// only the ratio between two dates means anything. taxPct: withheld before the dividend reaches you (0 = judge the call itself).
export function totalReturnSeries(closes: DatedPrices, actions: ShareAction[], dividends: XdDividend[], taxPct = 0): DatedPrices {
  if (closes.length === 0) return [];
  const factors = adjustmentFactors(closes, actions);
  const adjusted = closes.map(([, close], index) => close * factors[index]);
  const kept = 1 - taxPct / 100;
  const result: DatedPrices = [[closes[0][0], adjusted[0]]];
  for (let index = 1; index < closes.length; index += 1) {
    const [date] = closes[index];
    const previousDate = closes[index - 1][0];
    const paid = dividends
      .filter((dividend) => dividend.xdDate > previousDate && dividend.xdDate <= date)
      .reduce((sum, dividend) => sum + dividend.amountPerShare * kept * factors[index], 0);
    const growth = adjusted[index - 1] > 0 ? (adjusted[index] + paid) / adjusted[index - 1] : 1;
    result.push([date, result[index - 1][1] * growth]);
  }
  return result;
}

function lastIndexOnOrBefore(series: DatedPrices, date: string): number {
  let low = 0;
  let high = series.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (series[middle][0] <= date) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export interface Window {
  start: string;
  end: string;
}

// From the signal's day to N market days later, counted on the ASPI's calendar; null when that day has not come yet.
export function marketWindow(calendar: string[], signalDate: string, tradingDays: number): Window | null {
  const startIndex = calendar.findIndex((date) => date >= signalDate);
  if (startIndex === -1 || startIndex + tradingDays >= calendar.length) return null;
  return { start: calendar[startIndex], end: calendar[startIndex + tradingDays] };
}

// % return over the window, using the last known price on each side. Null when the stock did not trade inside the
// window at all: an unchanged price is then no evidence that the signal was right or wrong.
export function returnOver(series: DatedPrices, window: Window | null): number | null {
  if (!window) return null;
  const startIndex = lastIndexOnOrBefore(series, window.start);
  const endIndex = lastIndexOnOrBefore(series, window.end);
  if (startIndex < 0 || endIndex <= startIndex || series[startIndex][1] <= 0) return null;
  return Math.round((series[endIndex][1] / series[startIndex][1] - 1) * 10000) / 100;
}

// One price per calendar day, repeating the last known one on days without a trade, so a move that shows up
// after a quiet day is still counted.
export function fillForward(series: DatedPrices, calendar: string[]): DatedPrices {
  const filled: DatedPrices = [];
  for (const date of calendar) {
    const index = lastIndexOnOrBefore(series, date);
    if (index >= 0) filled.push([date, series[index][1]]);
  }
  return filled;
}
