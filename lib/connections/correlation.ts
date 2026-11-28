// Which stocks move together: correlation of daily returns over the last year. Pure.
// Only days when both stocks actually traded count: many CSE stocks skip days, and a run of "no change" days would
// make unrelated thin stocks look linked.
import { StockSeries } from '@/lib/backtest/engine';

export const CORRELATION_DAYS = 250; // about a year of trading days
export const MIN_SHARED_DAYS = 60; // fewer days traded together than this: too little to say
export const MIN_CORRELATION = 0.5;
export const TOP_PER_STOCK = 10; // the stock page shows 5; the Risk page checks pairs of holdings against all 10

export interface Correlated {
  stockId: number;
  correlation: number;
}

// date -> daily return, for days the stock traded (volume > 0) with a close the day before.
function dailyReturns(stock: StockSeries): Map<string, number> {
  const returns = new Map<string, number>();
  const points = stock.points.slice(-(CORRELATION_DAYS + 1));
  for (let index = 1; index < points.length; index++) {
    const [date, close, volume] = points[index];
    const previous = points[index - 1][1];
    if (volume > 0 && previous > 0) returns.set(date, close / previous - 1);
  }
  return returns;
}

// Pearson correlation over the days both traded; null when they share too few days or one never moved.
export function correlation(first: Map<string, number>, second: Map<string, number>): number | null {
  const pairs: [number, number][] = [];
  for (const [date, value] of first) {
    const other = second.get(date);
    if (other !== undefined) pairs.push([value, other]);
  }
  if (pairs.length < MIN_SHARED_DAYS) return null;
  const meanA = pairs.reduce((sum, [a]) => sum + a, 0) / pairs.length;
  const meanB = pairs.reduce((sum, [, b]) => sum + b, 0) / pairs.length;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (const [a, b] of pairs) {
    covariance += (a - meanA) * (b - meanB);
    varianceA += (a - meanA) ** 2;
    varianceB += (b - meanB) ** 2;
  }
  if (varianceA === 0 || varianceB === 0) return null;
  return covariance / Math.sqrt(varianceA * varianceB);
}

// For every stock, the few others it moved most closely with (correlation >= MIN_CORRELATION), strongest first.
// About 300 stocks = 45,000 pairs: fast enough to work out once and cache.
export function topCorrelations(stocks: StockSeries[]): Map<number, Correlated[]> {
  const returns = stocks.map((stock) => ({ stockId: stock.stockId, returns: dailyReturns(stock) })).filter((entry) => entry.returns.size >= MIN_SHARED_DAYS);
  const found = new Map<number, Correlated[]>();
  for (let first = 0; first < returns.length; first++) {
    for (let second = first + 1; second < returns.length; second++) {
      const value = correlation(returns[first].returns, returns[second].returns);
      if (value === null || value < MIN_CORRELATION) continue;
      const a = returns[first].stockId;
      const b = returns[second].stockId;
      found.set(a, [...(found.get(a) ?? []), { stockId: b, correlation: value }]);
      found.set(b, [...(found.get(b) ?? []), { stockId: a, correlation: value }]);
    }
  }
  for (const [stockId, list] of found) {
    found.set(stockId, list.sort((x, y) => y.correlation - x.correlation).slice(0, TOP_PER_STOCK));
  }
  return found;
}
