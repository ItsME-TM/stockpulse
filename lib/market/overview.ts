// Dashboard: the one-line market summary (ASPI move, S&P SL20, how many stocks rose and fell) and short dates.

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
