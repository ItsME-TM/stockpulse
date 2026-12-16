// Market breadth: is the whole market moving, or only a few heavy stocks? Pure.
// On the CSE a handful of big companies can carry the ASPI, so the index alone can hide that most shares are falling
// (or rising). Breadth counts the stocks themselves.
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { StockSeries } from '@/lib/backtest/engine';
import { blocks, bold, bullet, field, move, note, title } from '@/lib/telegram/layout';

export const BREADTH_AVERAGE_DAYS = [50, 200];
const YEAR_TRADING_DAYS = 250; // a 52-week window
const MIN_DAYS_FOR_HIGHS = 200; // a "new high" needs most of a year behind it
const TURNOVER_AVERAGE_DAYS = 20;
const BROAD_SHARE = 0.6; // 60% or more of the stocks that traded moved one way
const NARROW_SHARE = 0.4;
const UPTREND_PCT = 60; // share of stocks above their 200-day average
const DOWNTREND_PCT = 40;

export interface AboveAverage {
  days: number;
  above: number;
  counted: number; // stocks with enough history for this average
  pct: number | null;
}

export interface MarketBreadth {
  date: string;
  traded: number; // stocks with at least one trade that day
  rising: number;
  falling: number;
  unchanged: number;
  aboveAverage: AboveAverage[];
  newHighs: number;
  newLows: number;
  turnoverRs: number | null;
  turnoverVsAveragePct: number | null;
  aspiChangePct: number | null;
  verdict: string;
  history: BreadthDay[]; // the last HISTORY_DAYS trading days, oldest first, for the chart
}

export const HISTORY_DAYS = 120;
const HISTORY_AVERAGE_DAYS = 50;

export interface BreadthDay {
  date: string;
  rising: number;
  falling: number;
  advanceDecline: number; // running total of (rising - falling) over the shown days
  above50Pct: number | null; // share of stocks above their 50-day average
  aspi: number | null;
}

export interface BreadthInput {
  stocks: StockSeries[]; // adjusted closes, sorted by date
  turnover: [string, number][]; // [date, Rs] whole market, sorted by date
  aspi: [string, number][]; // [date, value] sorted by date
}

function newestDate(stocks: StockSeries[]): string | null {
  let newest: string | null = null;
  for (const stock of stocks) {
    const last = stock.points.at(-1);
    if (last && (newest === null || last[0] > newest)) newest = last[0];
  }
  return newest;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percent(part: number, whole: number): number | null {
  return whole > 0 ? (part / whole) * 100 : null;
}

// Change of the last value on or before `date` vs the one before it.
function lastChangePct(series: [string, number][], date: string): number | null {
  const upTo = series.filter(([day]) => day <= date);
  if (upTo.length < 2) return null;
  const before = upTo[upTo.length - 2][1];
  const now = upTo[upTo.length - 1][1];
  return before > 0 ? ((now - before) / before) * 100 : null;
}

function turnoverVsAverage(turnover: [string, number][], date: string): { today: number | null; vsAveragePct: number | null } {
  const todayIndex = turnover.findIndex(([day]) => day === date);
  if (todayIndex === -1) return { today: null, vsAveragePct: null };
  const today = turnover[todayIndex][1];
  const before = turnover.slice(Math.max(0, todayIndex - TURNOVER_AVERAGE_DAYS), todayIndex).map(([, value]) => value);
  if (before.length === 0) return { today, vsAveragePct: null };
  const usual = average(before);
  return { today, vsAveragePct: usual > 0 ? ((today - usual) / usual) * 100 : null };
}

function verdictFor(rising: number, falling: number, aspiChangePct: number | null, above200Pct: number | null): string {
  const moved = rising + falling;
  const risingShare = moved > 0 ? rising / moved : 0.5;
  let today = 'Mixed: about as many stocks rose as fell.';
  if (aspiChangePct !== null && aspiChangePct > 0 && risingShare < NARROW_SHARE) {
    today = 'Narrow: the ASPI rose but most stocks fell, so a few big names carried the index.';
  } else if (aspiChangePct !== null && aspiChangePct < 0 && risingShare > BROAD_SHARE) {
    today = 'The ASPI fell but most stocks rose: the weakness is in a few big names.';
  } else if (risingShare >= BROAD_SHARE) {
    today = 'Broad buying: most stocks rose.';
  } else if (risingShare <= NARROW_SHARE) {
    today = 'Broad selling: most stocks fell.';
  }
  if (above200Pct === null) return today;
  if (above200Pct >= UPTREND_PCT) return `${today} Most stocks are above their 200-day average (long-term uptrend).`;
  if (above200Pct <= DOWNTREND_PCT) return `${today} Most stocks are below their 200-day average (long-term downtrend).`;
  return today;
}

export function marketBreadth(input: BreadthInput): MarketBreadth | null {
  const date = newestDate(input.stocks);
  if (!date) return null;

  let traded = 0;
  let rising = 0;
  let falling = 0;
  let unchanged = 0;
  let newHighs = 0;
  let newLows = 0;
  const aboveCounts = BREADTH_AVERAGE_DAYS.map((days) => ({ days, above: 0, counted: 0 }));

  for (const stock of input.stocks) {
    const points = stock.points;
    const last = points.at(-1);
    if (!last || last[0] !== date) continue; // no price on the newest day (suspended, or not loaded)
    const closes = points.map((point) => point[1]);
    const close = last[1];

    if (last[2] > 0 && points.length >= 2) {
      traded += 1;
      const previous = closes[closes.length - 2];
      if (close > previous) rising += 1;
      else if (close < previous) falling += 1;
      else unchanged += 1;
    }

    for (const count of aboveCounts) {
      if (closes.length < count.days) continue;
      count.counted += 1;
      if (close > average(closes.slice(-count.days))) count.above += 1;
    }

    // Strictly above / below: many thin CSE stocks sit at one price for weeks, and that is neither a high nor a low.
    if (closes.length >= MIN_DAYS_FOR_HIGHS) {
      const priorYear = closes.slice(-YEAR_TRADING_DAYS - 1, -1);
      if (close > Math.max(...priorYear)) newHighs += 1;
      if (close < Math.min(...priorYear)) newLows += 1;
    }
  }

  const aboveAverage = aboveCounts.map((count) => ({ ...count, pct: percent(count.above, count.counted) }));
  const above200 = aboveAverage.find((count) => count.days === 200)?.pct ?? null;
  const aspiChangePct = lastChangePct(input.aspi, date);
  const turnover = turnoverVsAverage(input.turnover, date);

  return {
    date,
    traded,
    rising,
    falling,
    unchanged,
    aboveAverage,
    newHighs,
    newLows,
    turnoverRs: turnover.today,
    turnoverVsAveragePct: turnover.vsAveragePct,
    aspiChangePct,
    verdict: verdictFor(rising, falling, aspiChangePct, above200),
    history: breadthHistory(input.stocks, input.aspi),
  };
}

// Day by day: how many stocks rose and fell, the running advance-decline line, and the share above the 50-day average.
// One pass over each stock with a rolling sum, so 300 stocks x 400 days stays quick.
export function breadthHistory(stocks: StockSeries[], aspi: [string, number][], days = HISTORY_DAYS): BreadthDay[] {
  const byDate = new Map<string, { rising: number; falling: number; above: number; counted: number }>();
  const entry = (date: string) => {
    let found = byDate.get(date);
    if (!found) {
      found = { rising: 0, falling: 0, above: 0, counted: 0 };
      byDate.set(date, found);
    }
    return found;
  };
  for (const stock of stocks) {
    let rollingSum = 0;
    stock.points.forEach(([date, close, volume], index) => {
      rollingSum += close;
      if (index >= HISTORY_AVERAGE_DAYS) rollingSum -= stock.points[index - HISTORY_AVERAGE_DAYS][1];
      const day = entry(date);
      if (index > 0 && volume > 0) {
        const previous = stock.points[index - 1][1];
        if (close > previous) day.rising += 1;
        else if (close < previous) day.falling += 1;
      }
      if (index >= HISTORY_AVERAGE_DAYS - 1) {
        day.counted += 1;
        if (close > rollingSum / HISTORY_AVERAGE_DAYS) day.above += 1;
      }
    });
  }
  const aspiByDate = new Map(aspi);
  const dates = Array.from(byDate.keys()).sort().slice(-days);
  let running = 0;
  return dates.map((date) => {
    const day = byDate.get(date)!;
    running += day.rising - day.falling;
    return {
      date,
      rising: day.rising,
      falling: day.falling,
      advanceDecline: running,
      above50Pct: percent(day.above, day.counted),
      aspi: aspiByDate.get(date) ?? null,
    };
  });
}

function signedPct(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, 0)}%`;
}

function aboveText(breadth: MarketBreadth): string[] {
  return breadth.aboveAverage.filter((count) => count.pct !== null).map((count) => `${formatNumber(count.pct, 0)}% above their ${count.days}-day average`);
}

function turnoverText(breadth: MarketBreadth): string | null {
  if (breadth.turnoverRs === null) return null;
  const versus = breadth.turnoverVsAveragePct === null ? '' : ` (${signedPct(breadth.turnoverVsAveragePct)} vs the 20-day average)`;
  return `turnover ${formatRupeesShort(breadth.turnoverRs)}${versus}`;
}

// One line for the morning digest.
export function breadthLine(breadth: MarketBreadth): string {
  const parts = [
    `${breadth.rising} up, ${breadth.falling} down of ${breadth.traded} traded`,
    ...aboveText(breadth),
    `${breadth.newHighs} new 52-week highs, ${breadth.newLows} new lows`,
  ];
  const turnover = turnoverText(breadth);
  if (turnover) parts.push(turnover);
  return `Market breadth ${breadth.date}: ${parts.join(' · ')}. ${breadth.verdict}`;
}

// The /breadth reply.
export function formatBreadth(breadth: MarketBreadth | null): string {
  if (!breadth) return 'No market breadth yet: it needs the price history of every stock (Admin → Price history, all stocks).';
  const counts = [
    `▲ ${field('Rising', String(breadth.rising))}`,
    `▼ ${field('Falling', String(breadth.falling))}`,
    `▪ ${field('Unchanged', String(breadth.unchanged))}`,
    `of ${breadth.traded} that traded`,
  ];
  const lines = [
    ...aboveText(breadth).map((text) => bullet(`Stocks ${text}`)),
    bullet(`New 52-week highs: ${breadth.newHighs} · New lows: ${breadth.newLows}`),
  ];
  const turnover = turnoverText(breadth);
  if (turnover) lines.push(bullet(turnover.charAt(0).toUpperCase() + turnover.slice(1)));
  if (breadth.aspiChangePct !== null) lines.push(bullet(`ASPI: ${move(breadth.aspiChangePct)}`));
  return blocks(
    title('📶', 'Market breadth', breadth.date),
    bold(breadth.verdict),
    counts.join('\n'),
    lines.join('\n'),
    note('Why it matters: when the ASPI rises but most stocks fall, a few heavy shares are carrying it. Not financial advice.'),
  );
}
