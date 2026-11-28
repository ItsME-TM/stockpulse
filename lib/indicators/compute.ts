// Technical indicators from daily prices: RSI, MACD, moving averages, Bollinger bands, ATR, volume ratio.
import { ATR, BollingerBands, EMA, MACD, RSI, SMA } from 'technicalindicators';

export interface PriceRow {
  trade_date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
  volume: number | null;
}

export interface IndicatorRow {
  trade_date: string;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null; // needs migration 0017 (column) and ~200 trading days of history
  ema12: number | null;
  ema26: number | null;
  rsi14: number | null;
  macd: number | null;
  macd_signal: number | null;
  bb_upper: number | null;
  bb_lower: number | null;
  atr14: number | null;
  vol_ratio_20d: number | null;
  pct_from_52w_high: number | null;
  pct_from_52w_low: number | null;
}

const TRADING_DAYS_PER_YEAR = 252;
const VOLUME_AVERAGE_DAYS = 20;

function lastOf(values: number[]): number | null {
  return values.length > 0 ? values[values.length - 1] : null;
}

function round(value: number | null, digits = 4): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

// Computes the indicators for the LAST row of an oldest-first price series.
export function computeLatestIndicators(rows: PriceRow[]): IndicatorRow | null {
  if (rows.length < 2) return null;
  const closes = rows.map((row) => row.close);
  const highs = rows.map((row) => row.high ?? row.close);
  const lows = rows.map((row) => row.low ?? row.close);
  const volumes = rows.map((row) => row.volume ?? 0);
  const lastClose = closes[closes.length - 1];

  const macdSeries = MACD.calculate({
    values: closes,
    fastPeriod: 12,
    slowPeriod: 26,
    signalPeriod: 9,
    SimpleMAOscillator: false,
    SimpleMASignal: false,
  });
  const lastMacd = macdSeries.length > 0 ? macdSeries[macdSeries.length - 1] : null;
  const bands = BollingerBands.calculate({ period: 20, stdDev: 2, values: closes });
  const lastBand = bands.length > 0 ? bands[bands.length - 1] : null;

  const volumeWindow = volumes.slice(-VOLUME_AVERAGE_DAYS - 1, -1);
  const averageVolume = volumeWindow.length > 0 ? volumeWindow.reduce((sum, value) => sum + value, 0) / volumeWindow.length : 0;
  const todayVolume = volumes[volumes.length - 1];

  const yearCloses = closes.slice(-TRADING_DAYS_PER_YEAR);
  const yearHigh = Math.max(...yearCloses);
  const yearLow = Math.min(...yearCloses);

  return {
    trade_date: rows[rows.length - 1].trade_date,
    sma20: round(lastOf(SMA.calculate({ period: 20, values: closes }))),
    sma50: round(lastOf(SMA.calculate({ period: 50, values: closes }))),
    sma200: round(lastOf(SMA.calculate({ period: 200, values: closes }))),
    ema12: round(lastOf(EMA.calculate({ period: 12, values: closes }))),
    ema26: round(lastOf(EMA.calculate({ period: 26, values: closes }))),
    rsi14: round(lastOf(RSI.calculate({ period: 14, values: closes }))),
    macd: round(lastMacd?.MACD ?? null),
    macd_signal: round(lastMacd?.signal ?? null),
    bb_upper: round(lastBand?.upper ?? null),
    bb_lower: round(lastBand?.lower ?? null),
    atr14: round(lastOf(ATR.calculate({ period: 14, high: highs, low: lows, close: closes }))),
    vol_ratio_20d: averageVolume > 0 ? round(todayVolume / averageVolume) : null,
    pct_from_52w_high: round(((lastClose - yearHigh) / yearHigh) * 100),
    pct_from_52w_low: round(((lastClose - yearLow) / yearLow) * 100),
  };
}

// % change over N trading days, or null if there is not enough history.
export function percentChange(rows: PriceRow[], days: number): number | null {
  if (rows.length <= days) return null;
  const latest = rows[rows.length - 1].close;
  const earlier = rows[rows.length - 1 - days].close;
  if (!earlier) return null;
  return round(((latest - earlier) / earlier) * 100, 2);
}
