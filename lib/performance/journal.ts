// Decision journal: every buy and sell with your reason, then how it actually went. Pure.
// Looking back at your own reasons (and the AI's signal on that day) is how you learn which reasons make money.

export interface JournalTrade {
  id: number;
  symbol: string;
  stockId: number;
  tradeDate: string;
  kind: 'buy' | 'sell';
  price: number;
  notes: string | null;
  targetPrice: number | null;
  stopPrice: number | null;
}

export interface HorizonResult {
  label: string; // "1 month"
  stockPct: number | null; // null = not reached yet
  aspiPct: number | null;
}

export interface JournalEntry {
  trade: JournalTrade;
  signalThen: string | null; // AI signal on (or just before) the trade day
  horizons: HorizonResult[];
  nowPct: number | null; // price change from the trade price to the latest close
  targetHit: boolean;
  stopHit: boolean;
  verdict: string;
}

export const HORIZONS = [
  { label: '1 month', days: 30 },
  { label: '3 months', days: 91 },
  { label: '6 months', days: 182 },
];

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

// The first value on or after the date (the next trading day if the date was a holiday).
function valueOnOrAfter(series: [string, number][], date: string): number | null {
  const point = series.find(([pointDate]) => pointDate >= date);
  return point ? point[1] : null;
}

function valueOnOrBefore(series: [string, number][], date: string): number | null {
  let value: number | null = null;
  for (const [pointDate, pointValue] of series) {
    if (pointDate > date) break;
    value = pointValue;
  }
  return value;
}

function percent(from: number | null, to: number | null): number | null {
  if (from === null || to === null || from <= 0) return null;
  return (to / from - 1) * 100;
}

// For a buy, rising is good. For a sell, rising afterwards means you sold too early.
function verdictFor(trade: JournalTrade, nowPct: number | null, targetHit: boolean, stopHit: boolean): string {
  if (nowPct === null) return 'No price since the trade yet.';
  if (trade.kind === 'sell') {
    if (nowPct > 5) return `Up ${nowPct.toFixed(0)}% since you sold: you may have sold too early. What made you sell?`;
    if (nowPct < -5) return `Down ${Math.abs(nowPct).toFixed(0)}% since you sold: the sale saved you money.`;
    return 'About the same as when you sold.';
  }
  if (stopHit) return 'It fell to the price you said would prove you wrong. Did you act on it?';
  if (targetHit) return 'It reached your target. Did you take profit, or did you change the plan?';
  if (nowPct >= 0) return `Up ${nowPct.toFixed(1)}% so far.`;
  return `Down ${Math.abs(nowPct).toFixed(1)}% so far. Is your reason for buying still true?`;
}

export interface JournalInputs {
  trades: JournalTrade[];
  closes: Map<number, [string, number][]>; // stock -> [date, close] sorted
  aspi: [string, number][];
  signals: Map<number, [string, string][]>; // stock -> [analysis date, signal] sorted
  today: string;
}

export function buildJournal(inputs: JournalInputs): JournalEntry[] {
  return inputs.trades
    .map((trade) => {
      const closes = inputs.closes.get(trade.stockId) ?? [];
      const aspiThen = valueOnOrBefore(inputs.aspi, trade.tradeDate);
      const horizons = HORIZONS.map((horizon) => {
        const date = addDays(trade.tradeDate, horizon.days);
        if (date > inputs.today) return { label: horizon.label, stockPct: null, aspiPct: null };
        return { label: horizon.label, stockPct: percent(trade.price, valueOnOrAfter(closes, date)), aspiPct: percent(aspiThen, valueOnOrAfter(inputs.aspi, date)) };
      });

      const after = closes.filter(([date]) => date >= trade.tradeDate).map(([, close]) => close);
      const latest = after.length > 0 ? after[after.length - 1] : null;
      const targetHit = trade.targetPrice !== null && after.some((close) => close >= (trade.targetPrice as number));
      const stopHit = trade.stopPrice !== null && after.some((close) => close <= (trade.stopPrice as number));
      const nowPct = percent(trade.price, latest);
      const signalThen = (inputs.signals.get(trade.stockId) ?? []).filter(([date]) => date <= trade.tradeDate).at(-1)?.[1] ?? null;

      return { trade, signalThen, horizons, nowPct, targetHit, stopHit, verdict: verdictFor(trade, nowPct, targetHit, stopHit) };
    })
    .sort((a, b) => b.trade.tradeDate.localeCompare(a.trade.tradeDate));
}
