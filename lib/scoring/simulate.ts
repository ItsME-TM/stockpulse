// "Did following the AI pay?" A paper portfolio that, every trading day, holds an equal amount of each stock whose
// latest AI signal is BUY or STRONG BUY, and nothing else. Pure.
//
// No hindsight: the signal written after the close on day D is only used from day D to day D+1.
// Fees are charged on what changes hands each day, so a jumpy signal pays for its trading.
// Compared with the ASPI and with simply holding every analysed stock (did the signal pick better than the list?).
import { TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';

const BUY_SIGNALS = new Set(['BUY', 'STRONG_BUY']);

export interface SimulationInput {
  signals: Map<number, [string, string][]>; // stock -> [analysis date, signal], sorted by date
  closes: Map<number, [string, number][]>; // stock -> [date, close], sorted by date
  aspi: [string, number][];
  dates: string[]; // trading dates, sorted
}

export interface SimulationPoint {
  date: string;
  aiPct: number;
  allPct: number;
  aspiPct: number | null;
}

export interface SimulationResult {
  points: SimulationPoint[];
  aiPct: number;
  allPct: number;
  aspiPct: number | null;
  daysInvestedPct: number; // share of days with at least one BUY stock held
  averageHeld: number;
  feesPct: number; // total fees as % points of return given up
}

function latestOnOrBefore<T>(series: [string, T][] | undefined, date: string): T | null {
  if (!series) return null;
  let value: T | null = null;
  for (const [pointDate, pointValue] of series) {
    if (pointDate > date) break;
    value = pointValue;
  }
  return value;
}

type CloseLookup = Map<number, Map<string, number>>;

// date -> close per stock, built once: the replay looks up two closes per stock per day.
function lookupByDate(closes: Map<number, [string, number][]>): CloseLookup {
  const lookup: CloseLookup = new Map();
  for (const [stockId, series] of closes) lookup.set(stockId, new Map(series));
  return lookup;
}

function averageReturn(stockIds: number[], closes: CloseLookup, fromDate: string, toDate: string): { stockIds: number[]; returnPct: number } {
  const usable: number[] = [];
  let total = 0;
  for (const stockId of stockIds) {
    const from = closes.get(stockId)?.get(fromDate) ?? null;
    const to = closes.get(stockId)?.get(toDate) ?? null;
    if (from === null || to === null || from <= 0) continue;
    usable.push(stockId);
    total += to / from - 1;
  }
  return { stockIds: usable, returnPct: usable.length > 0 ? total / usable.length : 0 };
}

// Share of the portfolio bought or sold when moving from one equal-weight list to another.
export function turnover(before: number[], after: number[]): number {
  const weightBefore = new Map(before.map((stockId) => [stockId, 1 / before.length]));
  const weightAfter = new Map(after.map((stockId) => [stockId, 1 / after.length]));
  let changed = 0;
  for (const stockId of new Set([...before, ...after])) changed += Math.abs((weightAfter.get(stockId) ?? 0) - (weightBefore.get(stockId) ?? 0));
  return changed;
}

export function simulateFollowingAi(input: SimulationInput): SimulationResult | null {
  if (input.dates.length < 2) return null;
  const analysed = Array.from(input.signals.keys());
  const closes = lookupByDate(input.closes);
  let aiGrowth = 1;
  let allGrowth = 1;
  let feeDrag = 0;
  let held: number[] = [];
  let daysInvested = 0;
  let heldTotal = 0;
  const aspiBase = latestOnOrBefore(input.aspi, input.dates[0]);
  const points: SimulationPoint[] = [{ date: input.dates[0], aiPct: 0, allPct: 0, aspiPct: aspiBase === null ? null : 0 }];

  for (let index = 1; index < input.dates.length; index += 1) {
    const fromDate = input.dates[index - 1];
    const toDate = input.dates[index];
    const buyList = analysed.filter((stockId) => BUY_SIGNALS.has(latestOnOrBefore(input.signals.get(stockId), fromDate) ?? ''));
    const ai = averageReturn(buyList, closes, fromDate, toDate);
    const fee = turnover(held, ai.stockIds) * TYPICAL_FEE_RATE;
    held = ai.stockIds;
    aiGrowth *= (1 + ai.returnPct) * (1 - fee);
    feeDrag += fee;
    if (held.length > 0) daysInvested += 1;
    heldTotal += held.length;

    const withSignal = analysed.filter((stockId) => latestOnOrBefore(input.signals.get(stockId), fromDate) !== null);
    allGrowth *= 1 + averageReturn(withSignal, closes, fromDate, toDate).returnPct;

    const aspiNow = latestOnOrBefore(input.aspi, toDate);
    points.push({
      date: toDate,
      aiPct: (aiGrowth - 1) * 100,
      allPct: (allGrowth - 1) * 100,
      aspiPct: aspiBase === null || aspiNow === null ? null : (aspiNow / aspiBase - 1) * 100,
    });
  }

  const steps = input.dates.length - 1;
  const last = points[points.length - 1];
  return {
    points,
    aiPct: last.aiPct,
    allPct: last.allPct,
    aspiPct: last.aspiPct,
    daysInvestedPct: (daysInvested / steps) * 100,
    averageHeld: heldTotal / steps,
    feesPct: feeDrag * 100,
  };
}

const CLOSE_CALL_POINTS = 0.5;

// Plain verdict: did the signals beat the market, and did they pick better than the plain list?
export function simulationVerdict(result: SimulationResult): string {
  const parts: string[] = [];
  if (result.aspiPct !== null) {
    const gap = result.aiPct - result.aspiPct;
    if (Math.abs(gap) < CLOSE_CALL_POINTS) parts.push('Following the AI did about as well as the ASPI.');
    if (gap >= CLOSE_CALL_POINTS) parts.push(`Following the AI beat the ASPI by ${gap.toFixed(1)} points.`);
    if (gap <= -CLOSE_CALL_POINTS) parts.push(`Following the AI did ${(-gap).toFixed(1)} points worse than the ASPI.`);
  }
  const pickGap = result.aiPct - result.allPct;
  if (pickGap >= CLOSE_CALL_POINTS) parts.push('Its BUY picks did better than holding every analysed stock, so the signal added something.');
  if (pickGap <= -CLOSE_CALL_POINTS) parts.push('Holding every analysed stock did better than its BUY picks, so the signal did not add value yet.');
  if (Math.abs(pickGap) < CLOSE_CALL_POINTS) parts.push('Its picks did about as well as holding every analysed stock.');
  return parts.join(' ');
}
