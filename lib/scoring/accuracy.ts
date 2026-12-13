// Aggregates prediction_outcomes into the scorecard numbers (plan section 10).
import { gradeSignal, HOLD_BAND_PCT } from './scores';

export interface OutcomeRow {
  signal: string;
  confidence: number | null;
  model: string | null;
  symbol: string;
  ret_5d: number | null;
  ret_20d: number | null;
  aspi_ret_5d: number | null;
  hit_5d: boolean | null;
  hit_20d: boolean | null;
}

export interface GroupStats {
  label: string;
  count: number;
  hitRate5d: number | null;
  avgReturn5d: number | null;
  avgAspi5d: number | null;
  hitRate20d: number | null;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}

function rate(values: (boolean | null)[]): number | null {
  const known = values.filter((value): value is boolean => value !== null);
  if (known.length === 0) return null;
  return Math.round((known.filter(Boolean).length / known.length) * 1000) / 10;
}

function notNull(values: (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null);
}

export function groupStats(label: string, rows: OutcomeRow[]): GroupStats {
  return {
    label,
    count: rows.length,
    hitRate5d: rate(rows.map((row) => row.hit_5d)),
    avgReturn5d: average(notNull(rows.map((row) => row.ret_5d))),
    avgAspi5d: average(notNull(rows.map((row) => row.aspi_ret_5d))),
    hitRate20d: rate(rows.map((row) => row.hit_20d)),
  };
}

export function groupBy(rows: OutcomeRow[], keyOf: (row: OutcomeRow) => string): GroupStats[] {
  const groups = new Map<string, OutcomeRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return Array.from(groups, ([label, groupRows]) => groupStats(label, groupRows));
}

export function confidenceBucket(confidence: number | null): string {
  if (confidence === null) return 'unknown';
  if (confidence >= 0.7) return 'high (0.7+)';
  if (confidence >= 0.5) return 'medium (0.5-0.7)';
  return 'low (<0.5)';
}

// Older outcomes were graded on the raw return. Every row stores the 5-day ASPI return, so the 5-day grade is redone
// against the market here and old and new signals are judged the same way. (20-day grades are vs the ASPI from now on.)
// holdBand5d: the HOLD band from the stock's volatility (holdBandPct); 3% when unknown.
export function gradeVsMarket<T extends { signal: string; ret_5d: number | null; aspi_ret_5d: number | null; hit_5d: boolean | null }>(
  row: T,
  holdBand5d: number = HOLD_BAND_PCT,
): T {
  if (row.ret_5d === null) return row;
  return { ...row, hit_5d: gradeSignal(row.signal, row.ret_5d, row.aspi_ret_5d, holdBand5d) };
}
