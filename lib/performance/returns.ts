// Portfolio return vs the ASPI and T-bills. Pure.
//
// Time-weighted return (TWR): each day's return = (value today + dividends today - new money put in today) / value
// yesterday - 1, and the days are chained. New money added on a good or bad day therefore does not distort the %,
// which makes it fair to compare with an index. The rupee figures (invested, gain) are shown next to it.

export interface TransactionRow {
  stockId: number;
  tradeDate: string; // YYYY-MM-DD
  kind: 'opening' | 'buy' | 'sell' | 'dividend' | 'split'; // split = shares changed by a split / bonus / scrip, no money
  quantity: number | null;
  price: number | null;
  fees: number;
  amount: number | null;
}

export interface PerformancePoint {
  date: string;
  value: number;
  portfolioPct: number;
  aspiPct: number | null;
  tbillPct: number | null;
}

export interface PerformanceResult {
  startDate: string;
  points: PerformancePoint[];
  invested: number; // opening value + buys incl. fees
  withdrawn: number; // sell proceeds after fees
  dividends: number;
  currentValue: number;
  gainRs: number;
  portfolioPct: number;
  aspiPct: number | null;
  tbillPct: number | null;
  days: number;
}

const DAYS_PER_YEAR = 365;

function moneyIn(row: TransactionRow): number {
  if (row.kind === 'opening' || row.kind === 'buy') return (row.quantity ?? 0) * (row.price ?? 0) + row.fees;
  return 0;
}

function moneyOut(row: TransactionRow): number {
  if (row.kind === 'sell') return (row.quantity ?? 0) * (row.price ?? 0) - row.fees;
  return 0;
}

function quantityChange(row: TransactionRow): number {
  if (row.kind === 'opening' || row.kind === 'buy') return row.quantity ?? 0;
  if (row.kind === 'sell') return -(row.quantity ?? 0);
  if (row.kind === 'split') return row.quantity ?? 0; // shares added (negative for a consolidation)
  return 0;
}

function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000);
}

// T-bill return over a number of days at a yearly yield, compounded (before withholding tax).
export function tbillReturnPct(yearlyRatePct: number, days: number): number {
  return (Math.pow(1 + yearlyRatePct / 100, days / DAYS_PER_YEAR) - 1) * 100;
}

// The latest close on or before the date, from a stock's sorted [date, close] list. Moves `cursor` forward.
function closeOnOrBefore(series: [string, number][], date: string, cursor: { index: number }): number | null {
  while (cursor.index + 1 < series.length && series[cursor.index + 1][0] <= date) cursor.index += 1;
  if (cursor.index < 0 || series[cursor.index][0] > date) return null;
  return series[cursor.index][1];
}

export interface PerformanceInputs {
  transactions: TransactionRow[];
  closes: Map<number, [string, number][]>; // stock -> [date, close] sorted by date
  aspi: [string, number][]; // [date, value] sorted by date
  tradingDates: string[]; // dates to value the portfolio on, sorted, from the start date
  tbillRatePct: number | null;
}

export function computePerformance(inputs: PerformanceInputs): PerformanceResult | null {
  const transactions = [...inputs.transactions].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  if (transactions.length === 0) return null;
  const startDate = transactions[0].tradeDate;
  // Trade dates are included too, so a trade made after the latest price data still counts.
  const tradeDates = transactions.map((row) => row.tradeDate);
  const dates = Array.from(new Set([...tradeDates, ...inputs.tradingDates.filter((date) => date >= startDate)])).sort();

  const quantities = new Map<number, number>();
  const lastTradePrice = new Map<number, number>(); // used until the first close after a trade is known
  const cursors = new Map<number, { index: number }>();
  const aspiCursor = { index: -1 };
  const aspiStart = closeOnOrBefore(inputs.aspi, startDate, aspiCursor);

  let transactionIndex = 0;
  let previousValue = 0;
  let growth = 1;
  let invested = 0;
  let withdrawn = 0;
  let dividends = 0;
  const points: PerformancePoint[] = [];

  for (const date of dates) {
    let flowIn = 0;
    let flowOut = 0;
    let dividendsToday = 0;
    while (transactionIndex < transactions.length && transactions[transactionIndex].tradeDate <= date) {
      const row = transactions[transactionIndex];
      quantities.set(row.stockId, (quantities.get(row.stockId) ?? 0) + quantityChange(row));
      if (row.price !== null && row.kind !== 'split') lastTradePrice.set(row.stockId, row.price);
      flowIn += moneyIn(row);
      flowOut += moneyOut(row);
      if (row.kind === 'dividend') dividendsToday += row.amount ?? 0;
      transactionIndex += 1;
    }
    invested += flowIn;
    withdrawn += flowOut;
    dividends += dividendsToday;

    let value = 0;
    for (const [stockId, quantity] of quantities) {
      if (quantity <= 0) continue;
      if (!cursors.has(stockId)) cursors.set(stockId, { index: -1 });
      const close = closeOnOrBefore(inputs.closes.get(stockId) ?? [], date, cursors.get(stockId) as { index: number });
      value += quantity * (close ?? lastTradePrice.get(stockId) ?? 0);
    }

    // New money in counts against the day's gain; money taken out and dividends count as part of it.
    if (previousValue > 0) growth *= (value + flowOut + dividendsToday - flowIn) / previousValue;
    previousValue = value;

    const aspiToday = closeOnOrBefore(inputs.aspi, date, aspiCursor);
    const days = daysBetween(startDate, date);
    points.push({
      date,
      value,
      portfolioPct: (growth - 1) * 100,
      aspiPct: aspiStart && aspiToday ? (aspiToday / aspiStart - 1) * 100 : null,
      tbillPct: inputs.tbillRatePct === null ? null : tbillReturnPct(inputs.tbillRatePct, days),
    });
  }

  const last = points[points.length - 1];
  return {
    startDate,
    points,
    invested,
    withdrawn,
    dividends,
    currentValue: last.value,
    gainRs: last.value + withdrawn + dividends - invested,
    portfolioPct: last.portfolioPct,
    aspiPct: last.aspiPct,
    tbillPct: last.tbillPct,
    days: daysBetween(startDate, last.date),
  };
}
