// Dashboard master charts: lines the market, world prices, foreign flow and your stocks up on the same CSE trading days,
// and works out % changes, the ASPI in dollars and gold, and how closely things moved together (correlation).
import { COMMODITIES } from '@/lib/commodities/catalogue';
import { findImpact } from '@/lib/macro/factors';

export type DatedValues = [string, number][]; // sorted by date

// World prices shown on the master charts, in a fixed order (colour follows the price, never its position).
export const WORLD_CODES = ['brent', 'usd_lkr', 'gold', 'wheat', 'coal'] as const;
export type WorldCode = (typeof WORLD_CODES)[number];

export const WORLD_LABELS: Record<WorldCode, string> = {
  brent: 'Brent oil',
  usd_lkr: 'USD/LKR',
  gold: 'Gold',
  wheat: 'Wheat',
  coal: 'Coal',
};

export interface MasterStock {
  stockId: number;
  symbol: string;
  sector: string | null;
  driver: WorldCode; // the world price that matters most for it
  driverWhy: string | null;
  closes: (number | null)[]; // lined up on MasterData.dates
}

export interface MasterData {
  dates: string[]; // CSE trading days, oldest first
  aspi: (number | null)[];
  sl20: (number | null)[];
  foreignNet: (number | null)[]; // Rs, foreign buying minus selling that day
  world: Record<WorldCode, (number | null)[]>;
  stocks: MasterStock[];
}

// Each date's value is the last one on or before it (world markets trade on other days than the CSE); null before the first.
export function alignAsOf(dates: string[], series: DatedValues): (number | null)[] {
  let cursor = -1;
  return dates.map((date) => {
    while (cursor + 1 < series.length && series[cursor + 1][0] <= date) cursor += 1;
    return cursor < 0 ? null : series[cursor][1];
  });
}

// Only that exact date's value (for daily flows, where carrying a value forward would be wrong).
export function alignExact(dates: string[], series: DatedValues): (number | null)[] {
  const byDate = new Map(series);
  return dates.map((date) => byDate.get(date) ?? null);
}

// % change from the first value in the window (null where there is no value yet).
export function rebase(values: (number | null)[]): (number | null)[] {
  const base = values.find((value) => value !== null && value !== 0) ?? null;
  return values.map((value) => (base === null || value === null ? null : Math.round((value / base - 1) * 10000) / 100));
}

// a / b for each day, e.g. the ASPI divided by rupees per dollar = the ASPI in dollars.
export function ratio(a: (number | null)[], b: (number | null)[]): (number | null)[] {
  return a.map((value, index) => {
    const divisor = b[index];
    return value === null || divisor === null || divisor === 0 ? null : value / divisor;
  });
}

// Day-on-day % returns; the first day (and any day after a gap) is null.
export function dailyReturns(values: (number | null)[]): (number | null)[] {
  return values.map((value, index) => {
    const before = index > 0 ? values[index - 1] : null;
    return value === null || before === null || before === 0 ? null : (value / before - 1) * 100;
  });
}

export const MIN_CORRELATION_DAYS = 10;

// Pearson correlation over the days where both have a value; null with too few days or no movement.
export function correlation(a: (number | null)[], b: (number | null)[]): { value: number | null; days: number } {
  const pairs: [number, number][] = [];
  a.forEach((value, index) => {
    const other = b[index];
    if (value !== null && other !== null && Number.isFinite(value) && Number.isFinite(other)) pairs.push([value, other]);
  });
  if (pairs.length < MIN_CORRELATION_DAYS) return { value: null, days: pairs.length };
  const meanA = pairs.reduce((sum, [x]) => sum + x, 0) / pairs.length;
  const meanB = pairs.reduce((sum, [, y]) => sum + y, 0) / pairs.length;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (const [x, y] of pairs) {
    covariance += (x - meanA) * (y - meanB);
    varianceA += (x - meanA) ** 2;
    varianceB += (y - meanB) ** 2;
  }
  if (varianceA === 0 || varianceB === 0) return { value: null, days: pairs.length };
  return { value: Math.round((covariance / Math.sqrt(varianceA * varianceB)) * 100) / 100, days: pairs.length };
}

// The world price with the strongest effect on a stock (company override, then its sector); the rupee when none is known.
export function driverFor(symbol: string, sector: string | null): { code: WorldCode; why: string | null } {
  let best: { code: WorldCode; why: string; strength: number } | null = null;
  for (const code of WORLD_CODES) {
    const factorKey = COMMODITIES.find((commodity) => commodity.code === code)?.factorKey;
    if (!factorKey) continue;
    const impact = findImpact(factorKey, sector, symbol);
    if (impact && (!best || impact.strength > best.strength)) best = { code, why: impact.why, strength: impact.strength };
  }
  return best ? { code: best.code, why: best.why } : { code: 'usd_lkr', why: null };
}

// The last `tradingDays` days of every series.
export function sliceWindow(data: MasterData, tradingDays: number): MasterData {
  const start = Math.max(0, data.dates.length - tradingDays);
  const cut = <T,>(values: T[]) => values.slice(start);
  return {
    dates: cut(data.dates),
    aspi: cut(data.aspi),
    sl20: cut(data.sl20),
    foreignNet: cut(data.foreignNet),
    world: Object.fromEntries(WORLD_CODES.map((code) => [code, cut(data.world[code])])) as Record<WorldCode, (number | null)[]>,
    stocks: data.stocks.map((stock) => ({ ...stock, closes: cut(stock.closes) })),
  };
}

export interface HeatmapRow {
  label: string;
  cells: { column: string; value: number | null; days: number }[];
}

export const HEATMAP_COLUMNS = ['Brent oil', 'Gold', 'USD/LKR', 'Foreign buying'] as const;

// How each of the ASPI, the S&P SL20 and your stocks moved with oil, gold, the rupee (daily returns vs daily returns)
// and with foreign net buying (the day's Rs figure vs the day's return).
export function heatmap(window: MasterData): HeatmapRow[] {
  const drivers = [dailyReturns(window.world.brent), dailyReturns(window.world.gold), dailyReturns(window.world.usd_lkr), window.foreignNet];
  const rows: { label: string; values: (number | null)[] }[] = [
    { label: 'ASPI', values: window.aspi },
    { label: 'S&P SL20', values: window.sl20 },
    ...window.stocks.map((stock) => ({ label: stock.symbol.split('.')[0], values: stock.closes })),
  ];
  return rows.map(({ label, values }) => {
    const returns = dailyReturns(values);
    return { label, cells: drivers.map((driver, index) => ({ column: HEATMAP_COLUMNS[index], ...correlation(returns, driver) })) };
  });
}

// Plain words for a correlation, for the tooltip.
export function correlationWords(value: number | null): string {
  if (value === null) return 'not enough data';
  const size = Math.abs(value);
  const strength = size >= 0.6 ? 'strongly' : size >= 0.3 ? 'somewhat' : 'hardly';
  if (size < 0.1) return 'no clear link';
  return value > 0 ? `${strength} moved together` : `${strength} moved in opposite directions`;
}
