// Indicator lines for the stock page chart: SMA20, SMA50, SMA200, Bollinger bands and RSI(14) for every day, not just the last.
// indicators_daily only keeps the newest row per run, so the chart works these out from the price history instead.
import { BollingerBands, RSI, SMA } from 'technicalindicators';

export interface TechnicalInput {
  date: string;
  close: number;
  volume: number | null;
}

export interface TechnicalPoint {
  date: string;
  close: number;
  volume: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null; // null until there are 200 days of prices
  bbUpper: number | null;
  bbLower: number | null;
  rsi14: number | null;
}

// technicalindicators returns a shorter array (no value until the window is full); line it up with the dates.
function alignEnd<T>(values: T[], length: number): (T | null)[] {
  return [...Array<null>(Math.max(0, length - values.length)).fill(null), ...values];
}

function rounded(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(value * 10000) / 10000;
}

// Oldest-first prices in; the same days out with the indicator values (null until there is enough history).
// Pass some extra days before the ones you show so the 50-day and 200-day averages are already filled at the start of
// the chart (when that much history exists),
// then keep only the last `keep` days.
export function technicalSeries(rows: TechnicalInput[], keep = rows.length): TechnicalPoint[] {
  const closes = rows.map((row) => row.close);
  const sma20 = alignEnd(SMA.calculate({ period: 20, values: closes }), closes.length);
  const sma50 = alignEnd(SMA.calculate({ period: 50, values: closes }), closes.length);
  const sma200 = alignEnd(SMA.calculate({ period: 200, values: closes }), closes.length);
  const bands = alignEnd(BollingerBands.calculate({ period: 20, stdDev: 2, values: closes }), closes.length);
  const rsi = alignEnd(RSI.calculate({ period: 14, values: closes }), closes.length);
  const points = rows.map((row, index) => ({
    date: row.date,
    close: row.close,
    volume: row.volume,
    sma20: rounded(sma20[index]),
    sma50: rounded(sma50[index]),
    sma200: rounded(sma200[index]),
    bbUpper: rounded(bands[index]?.upper),
    bbLower: rounded(bands[index]?.lower),
    rsi14: rounded(rsi[index]),
  }));
  return points.slice(Math.max(0, points.length - keep));
}
