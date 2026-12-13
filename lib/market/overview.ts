// Dashboard overview: the one-line market summary and the master chart's series (ASPI, S&P SL20 and your holdings,
// each as % change from the start of the chosen range, plus ASPI turnover).

export interface IndexRow {
  date: string;
  value: number;
  changePct: number | null;
  turnover: number | null;
}

export interface DayBreadth {
  rising: number;
  falling: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-11" -> "11 Dec"; with the year -> "11 Dec 2026".
export function shortDate(isoDate: string, withYear = false): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  return `${day} ${MONTHS[month - 1]}${withYear ? ` ${year}` : ''}`;
}

function moveWords(changePct: number | null): string {
  if (changePct === null || !Number.isFinite(changePct)) return 'was at';
  if (changePct > 0) return `rose ${changePct.toFixed(2)}% to`;
  if (changePct < 0) return `fell ${Math.abs(changePct).toFixed(2)}% to`;
  return 'was flat at';
}

function signedPct(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

// One informative sentence for the top card, e.g.
// "ASPI rose 0.46% to 20,967 on 11 Dec (S&P SL20 +0.57%), with 128 stocks up and 87 down."
export function oneLineBrief(input: { aspi: IndexRow | null; sl20: IndexRow | null; breadth: DayBreadth | null }): string | null {
  const { aspi, sl20, breadth } = input;
  if (!aspi) return null;
  let sentence = `ASPI ${moveWords(aspi.changePct)} ${Math.round(aspi.value).toLocaleString('en-US')} on ${shortDate(aspi.date)}`;
  if (sl20 && sl20.date === aspi.date && sl20.changePct !== null && Number.isFinite(sl20.changePct)) sentence += ` (S&P SL20 ${signedPct(sl20.changePct)})`;
  if (breadth && breadth.rising + breadth.falling > 0) sentence += `, with ${breadth.rising} stocks up and ${breadth.falling} down`;
  return `${sentence}.`;
}

// Stocks that rose and fell between the two latest trading days.
export function dayBreadth(rows: { stockId: number; date: string; close: number }[], latestDate: string, priorDate: string): DayBreadth {
  const latest = new Map<number, number>();
  const prior = new Map<number, number>();
  for (const row of rows) {
    if (row.date === latestDate) latest.set(row.stockId, row.close);
    else if (row.date === priorDate) prior.set(row.stockId, row.close);
  }
  let rising = 0;
  let falling = 0;
  for (const [stockId, close] of latest) {
    const before = prior.get(stockId);
    if (before === undefined) continue;
    if (close > before) rising += 1;
    else if (close < before) falling += 1;
  }
  return { rising, falling };
}

export interface HoldingCloses {
  quantity: number;
  closes: [string, number][]; // sorted by date
}

// What today's holdings were worth on each date (the last known close of each), or null until every holding has a price.
export function holdingsValueByDate(dates: string[], holdings: HoldingCloses[]): (number | null)[] {
  if (holdings.length === 0) return dates.map(() => null);
  const cursors = holdings.map(() => -1);
  return dates.map((date) => {
    let total = 0;
    for (let index = 0; index < holdings.length; index++) {
      const { closes, quantity } = holdings[index];
      while (cursors[index] + 1 < closes.length && closes[cursors[index] + 1][0] <= date) cursors[index] += 1;
      if (cursors[index] < 0) return null;
      total += closes[cursors[index]][1] * quantity;
    }
    return total;
  });
}

export interface OverviewDay {
  date: string;
  aspi: number | null;
  sl20: number | null;
  holdings: number | null;
  turnover: number | null;
}

// One row per ASPI trading day, with the S&P SL20 and your holdings' value lined up on it.
export function overviewDays(aspi: IndexRow[], sl20: IndexRow[], holdings: HoldingCloses[]): OverviewDay[] {
  const sl20ByDate = new Map(sl20.map((row) => [row.date, row.value]));
  const dates = aspi.map((row) => row.date);
  const values = holdingsValueByDate(dates, holdings);
  return aspi.map((row, index) => ({
    date: row.date,
    aspi: row.value,
    sl20: sl20ByDate.get(row.date) ?? null,
    holdings: values[index],
    turnover: row.turnover,
  }));
}

export type OverviewSeriesKey = 'aspi' | 'sl20' | 'holdings';

export interface OverviewPoint {
  date: string;
  aspi: number | null;
  sl20: number | null;
  holdings: number | null;
  turnover: number | null;
}

// The last `tradingDays` days, each line as % change from its first value in the window.
export function rebaseWindow(days: OverviewDay[], tradingDays: number): { points: OverviewPoint[]; changes: Record<OverviewSeriesKey, number | null> } {
  const window = days.slice(-tradingDays);
  const keys: OverviewSeriesKey[] = ['aspi', 'sl20', 'holdings'];
  const bases = Object.fromEntries(keys.map((key) => [key, window.find((day) => day[key] !== null && day[key] !== 0)?.[key] ?? null])) as Record<OverviewSeriesKey, number | null>;
  const points = window.map((day) => {
    const point: OverviewPoint = { date: day.date, aspi: null, sl20: null, holdings: null, turnover: day.turnover };
    for (const key of keys) {
      const base = bases[key];
      const value = day[key];
      point[key] = base !== null && value !== null ? Math.round(((value / base - 1) * 100) * 100) / 100 : null;
    }
    return point;
  });
  const changes = Object.fromEntries(keys.map((key) => [key, [...points].reverse().find((point) => point[key] !== null)?.[key] ?? null])) as Record<OverviewSeriesKey, number | null>;
  return { points, changes };
}
