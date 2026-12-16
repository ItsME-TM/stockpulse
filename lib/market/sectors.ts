// Sector heatmap: how each CSE sector moved over 1 week, 1 month and 3 months. Pure.
// Median of the stocks in the sector, not an average: one thinly traded stock doubling would distort an average.
import { normalizeSector } from '@/lib/macro/factors';

export const PERIODS = [
  { key: 'week', label: '1 week', tradingDays: 5 },
  { key: 'month', label: '1 month', tradingDays: 21 },
  { key: 'quarter', label: '3 months', tradingDays: 63 },
] as const;

export type PeriodKey = (typeof PERIODS)[number]['key'];

export interface SectorMove {
  sector: string;
  stocks: number;
  changes: Record<PeriodKey, number | null>; // median % change
  risingShare: number | null; // % of the sector's stocks up over 1 month
  isYours: boolean;
}

const MIN_STOCKS = 2; // a "sector" of one stock is just that stock

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

// The comparison dates: today's close and the close N trading days earlier, from a sorted list of trading dates.
export function periodDates(tradingDates: string[]): { now: string; past: Record<PeriodKey, string | null> } | null {
  if (tradingDates.length === 0) return null;
  const lastIndex = tradingDates.length - 1;
  const pastDate = (days: number) => (lastIndex - days >= 0 ? tradingDates[lastIndex - days] : null);
  return {
    now: tradingDates[lastIndex],
    past: { week: pastDate(PERIODS[0].tradingDays), month: pastDate(PERIODS[1].tradingDays), quarter: pastDate(PERIODS[2].tradingDays) },
  };
}

export function sectorMoves(
  stocks: { id: number; sector: string | null }[],
  closes: Map<string, Map<number, number>>, // date -> stock -> close
  dates: { now: string; past: Record<PeriodKey, string | null> },
  heldSectors: Set<string>, // sector names of your holdings, as stored
): SectorMove[] {
  // Grouped by the normalised key (so "Capital Goods" and "capital goods" are one sector), shown by the first name seen.
  const bySector = new Map<string, { name: string; stockIds: number[] }>();
  for (const stock of stocks) {
    if (!stock.sector || stock.sector === 'Unknown') continue;
    const key = normalizeSector(stock.sector);
    const group = bySector.get(key) ?? { name: stock.sector, stockIds: [] };
    group.stockIds.push(stock.id);
    bySector.set(key, group);
  }
  const heldKeys = new Set(Array.from(heldSectors, normalizeSector));
  const nowCloses = closes.get(dates.now) ?? new Map<number, number>();

  const moves: SectorMove[] = [];
  for (const [key, { name: sector, stockIds }] of bySector) {
    const changes = {} as Record<PeriodKey, number | null>;
    let rising = 0;
    let counted = 0;
    for (const period of PERIODS) {
      const pastDate = dates.past[period.key];
      const pastCloses = pastDate ? closes.get(pastDate) : undefined;
      const values: number[] = [];
      for (const stockId of stockIds) {
        const now = nowCloses.get(stockId);
        const before = pastCloses?.get(stockId);
        if (now === undefined || before === undefined || before <= 0) continue;
        const change = (now / before - 1) * 100;
        values.push(change);
        if (period.key === 'month') {
          counted += 1;
          if (change > 0) rising += 1;
        }
      }
      changes[period.key] = values.length >= MIN_STOCKS ? median(values) : null;
    }
    if (PERIODS.every((period) => changes[period.key] === null)) continue;
    moves.push({ sector, stocks: stockIds.length, changes, risingShare: counted > 0 ? (rising / counted) * 100 : null, isYours: heldKeys.has(key) });
  }
  // Best month first; while months are missing (or level), the best week decides.
  return moves.sort(
    (a, b) => (b.changes.month ?? -Infinity) - (a.changes.month ?? -Infinity) || (b.changes.week ?? -Infinity) - (a.changes.week ?? -Infinity),
  );
}

// Every trading day in a window: the ASPI's days plus the days stocks have prices for. The ASPI is only saved from the
// day the app started, while stock prices are loaded a year back, so the ASPI alone would leave the month and
// 3-month comparisons empty for the first months.
export function mergeTradingDates(...lists: string[][]): string[] {
  return Array.from(new Set(lists.flat())).sort();
}

// Diverging colour step for a cell: two hues (blue up, orange down) with a neutral grey middle.
export type HeatStep = -3 | -2 | -1 | 0 | 1 | 2 | 3;
const STEP_LIMITS = [1, 4, 8]; // % change at which each stronger step starts

export function heatStep(changePct: number | null): HeatStep {
  if (changePct === null) return 0;
  const size = Math.abs(changePct);
  let step = 0;
  for (const limit of STEP_LIMITS) {
    if (size >= limit) step += 1;
  }
  return (changePct < 0 ? -step : step) as HeatStep;
}

// Sorting and filtering for the sector moves full view.
export type SectorSort = PeriodKey | 'rising' | 'name';
export type SectorDirection = 'all' | 'up' | 'down';

// Biggest first; sectors with no figure go last.
function byNumber(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

// Sort and filter sectors for the full view. "Up" and "Down" use the period being sorted by (one month when sorting by
// name or rising share).
export function arrangeSectors(moves: SectorMove[], sort: SectorSort, direction: SectorDirection, onlyYours: boolean): SectorMove[] {
  const period: PeriodKey = sort === 'rising' || sort === 'name' ? 'month' : sort;
  const kept = moves.filter((move) => {
    if (onlyYours && !move.isYours) return false;
    const change = move.changes[period];
    if (direction === 'up') return change !== null && change > 0;
    if (direction === 'down') return change !== null && change < 0;
    return true;
  });
  return [...kept].sort((a, b) => {
    if (sort === 'name') return a.sector.localeCompare(b.sector);
    if (sort === 'rising') return byNumber(a.risingShare, b.risingShare) || a.sector.localeCompare(b.sector);
    return byNumber(a.changes[sort], b.changes[sort]) || a.sector.localeCompare(b.sector);
  });
}
