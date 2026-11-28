// Price-chart numbers for the trader rules: RSI, moving-average crosses and trailing stops. Pure.
// Closes must already be adjusted for splits / bonus issues, or a split looks like a crash.
import { RSI } from 'technicalindicators';

export const AVERAGE_DAYS = [20, 50, 200];
const RSI_PERIOD = 14;
const PERCENT = 100;

export interface AverageNow {
  now: number | null; // average of the last N closes, including today
  before: number | null; // the same average one trading day earlier
}

export interface TechnicalSnapshot {
  date: string;
  close: number;
  previousClose: number | null;
  rsi14: number | null;
  averages: Record<number, AverageNow>;
}

export interface HoldingPeak {
  highestClose: number;
  highestOn: string;
  since: string; // the day this holding started (bought, or tracking started)
}

function averageOf(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function movingAverage(closes: number[], days: number, endIndex: number): number | null {
  if (endIndex + 1 < days) return null;
  return averageOf(closes.slice(endIndex + 1 - days, endIndex + 1));
}

// series: [date, close] oldest first.
export function technicalSnapshot(series: [string, number][]): TechnicalSnapshot | null {
  if (series.length === 0) return null;
  const closes = series.map(([, close]) => close);
  const lastIndex = closes.length - 1;
  const rsiValues = RSI.calculate({ period: RSI_PERIOD, values: closes });
  const averages: Record<number, AverageNow> = {};
  for (const days of AVERAGE_DAYS) {
    averages[days] = { now: movingAverage(closes, days, lastIndex), before: movingAverage(closes, days, lastIndex - 1) };
  }
  return {
    date: series[lastIndex][0],
    close: closes[lastIndex],
    previousClose: lastIndex > 0 ? closes[lastIndex - 1] : null,
    rsi14: rsiValues.length > 0 ? rsiValues[rsiValues.length - 1] : null,
    averages,
  };
}

// Did the close cross the N-day average on the newest day? 'below' = was at or above it yesterday, below today.
export function crossedAverage(snapshot: TechnicalSnapshot, days: number, direction: 'below' | 'above'): boolean {
  const average = snapshot.averages[days];
  if (!average || average.now === null || average.before === null || snapshot.previousClose === null) return false;
  if (direction === 'below') return snapshot.previousClose >= average.before && snapshot.close < average.now;
  return snapshot.previousClose <= average.before && snapshot.close > average.now;
}

// % the price is below the highest close since you bought (0 when at or above it).
export function dropFromPeakPct(price: number, peak: HoldingPeak): number {
  if (peak.highestClose <= 0 || price >= peak.highestClose) return 0;
  return ((peak.highestClose - price) / peak.highestClose) * PERCENT;
}

export interface RunTrade {
  tradeDate: string;
  kind: string; // opening | buy | sell | split | dividend
  quantity: number | null;
}

// The day your current holding of a stock started: the first buy after you last held none (oldest-first trades).
export function currentRunStart(trades: RunTrade[]): string | null {
  let quantity = 0;
  let start: string | null = null;
  for (const trade of trades) {
    const shares = trade.quantity ?? 0;
    if (trade.kind === 'opening' || trade.kind === 'buy') {
      if (quantity <= 0) start = trade.tradeDate;
      quantity += shares;
    } else if (trade.kind === 'sell') {
      quantity -= shares;
      if (quantity <= 0) start = null;
    } else if (trade.kind === 'split') {
      quantity += shares;
    }
  }
  return quantity > 0 ? start : null;
}
