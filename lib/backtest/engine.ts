// Strategy backtester (pure): replays a simple stock-picking rule over past CSE prices and compares it with the ASPI.
// Honest by construction: each rebalance only looks at prices up to that day, every trade pays the CSE fees,
// stocks too thin to buy are skipped, and cash dividends (after tax) are counted.
import { TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';
import { DIVIDEND_TAX_PCT } from '@/lib/events/income';

export type StrategyKey = 'momentum' | 'trend' | 'low_volatility' | 'dividend_yield' | 'ai_signals';
export type RebalanceEvery = 'monthly' | 'quarterly';

export interface StrategyInfo {
  key: StrategyKey;
  label: string;
  description: string;
  lookbackDays: number; // trading days of history needed before the first pick
}

export const STRATEGIES: StrategyInfo[] = [
  { key: 'momentum', label: 'Momentum', description: 'Buy the stocks that rose the most over the last 3 months.', lookbackDays: 63 },
  { key: 'trend', label: 'Trend', description: 'Buy stocks trading above a rising 50-day average, the furthest above first.', lookbackDays: 55 },
  { key: 'low_volatility', label: 'Low volatility', description: 'Buy the calmest stocks: the smallest daily swings over the last 3 months.', lookbackDays: 63 },
  {
    key: 'dividend_yield',
    label: 'Dividend yield',
    description: 'Buy the highest dividend yields (cash dividends of the last 12 months on file ÷ price).',
    lookbackDays: 20,
  },
  {
    key: 'ai_signals',
    label: "The app's signals",
    description: 'Buy the stocks the app rated BUY or STRONG BUY (highest score first), using only signals made on or before each rebalance day. Starts when signals were first saved.',
    lookbackDays: 0,
  },
];

const SIGNAL_FRESH_DAYS = 10; // a signal older than this on the rebalance day no longer counts

const MOMENTUM_DAYS = 63;
const TREND_AVERAGE_DAYS = 50;
const TREND_SLOPE_DAYS = 5; // the 50-day average must be higher than 5 days earlier
const VOLATILITY_DAYS = 63;
const TURNOVER_DAYS = 20;
const LIQUIDITY_TRADE_DAYS = 5; // you should be able to buy the position within this many days...
const LIQUIDITY_SHARE_OF_VOLUME = 0.2; // ...trading at most this share of each day's turnover
const DIVIDEND_YEAR_DAYS = 365;
const MIN_DAYS_FOR_YEARLY_RATE = 180;
const DAYS_PER_YEAR = 365;

export interface StockSeries {
  stockId: number;
  symbol: string;
  points: [string, number, number][]; // [date, close (adjusted for splits), volume] sorted by date
}

export interface BacktestInput {
  stocks: StockSeries[];
  aspi: [string, number][]; // [date, value] sorted
  dividends: Map<number, [string, number][]>; // stock -> [ex-date, Rs per share]
  signals?: Map<number, [string, number, boolean][]>; // stock -> [analysis date, final score, is BUY / STRONG_BUY] sorted (ai_signals)
  strategy: StrategyKey;
  topN: number;
  rebalance: RebalanceEvery;
  capitalRs: number;
  feeRate?: number;
}

export interface BacktestPoint {
  date: string;
  value: number;
  portfolioPct: number;
  aspiPct: number | null;
}

export interface Rebalance {
  date: string;
  picks: string[];
  feesRs: number;
  skippedThin: number; // stocks the rule liked but that trade too little to buy
}

export interface BacktestResult {
  startDate: string;
  endDate: string;
  days: number;
  points: BacktestPoint[];
  rebalances: Rebalance[];
  finalValueRs: number;
  totalReturnPct: number;
  aspiReturnPct: number | null;
  yearlyReturnPct: number | null; // only from 6 months of data
  maxDrawdownPct: number;
  feesRs: number;
  dividendsRs: number;
}

// ---- Rules: a score per stock from its history up to (and including) index `at`; higher is better, null = skip ----

function closesUpTo(points: [string, number, number][], at: number, count: number): number[] {
  return points.slice(Math.max(0, at - count + 1), at + 1).map((point) => point[1]);
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function momentumScore(points: [string, number, number][], at: number): number | null {
  if (at < MOMENTUM_DAYS) return null;
  const before = points[at - MOMENTUM_DAYS][1];
  return before > 0 ? points[at][1] / before - 1 : null;
}

function trendScore(points: [string, number, number][], at: number): number | null {
  if (at < TREND_AVERAGE_DAYS + TREND_SLOPE_DAYS) return null;
  const averageNow = average(closesUpTo(points, at, TREND_AVERAGE_DAYS));
  const averageBefore = average(closesUpTo(points, at - TREND_SLOPE_DAYS, TREND_AVERAGE_DAYS));
  const above = points[at][1] / averageNow - 1;
  if (above <= 0 || averageNow <= averageBefore) return null;
  return above;
}

function lowVolatilityScore(points: [string, number, number][], at: number): number | null {
  if (at < VOLATILITY_DAYS) return null;
  const closes = closesUpTo(points, at, VOLATILITY_DAYS + 1);
  const returns: number[] = [];
  for (let index = 1; index < closes.length; index++) {
    if (closes[index - 1] > 0) returns.push(closes[index] / closes[index - 1] - 1);
  }
  if (returns.length < VOLATILITY_DAYS / 2) return null;
  const mean = average(returns);
  const spread = Math.sqrt(average(returns.map((value) => (value - mean) ** 2)));
  // A stock that didn't trade has no swings: it isn't calm, it's stuck.
  if (spread === 0) return null;
  return -spread;
}

function dividendYieldScore(points: [string, number, number][], at: number, dividends: [string, number][]): number | null {
  const date = points[at][0];
  const yearAgo = new Date(Date.parse(date) - DIVIDEND_YEAR_DAYS * 86_400_000).toISOString().slice(0, 10);
  const paid = dividends.filter(([exDate]) => exDate > yearAgo && exDate <= date).reduce((sum, [, amount]) => sum + amount, 0);
  if (paid <= 0 || points[at][1] <= 0) return null;
  return paid / points[at][1];
}

// The newest saved signal on or before the day (and not stale): its score if it said BUY / STRONG BUY.
export function signalScore(signals: [string, number, boolean][], date: string): number | null {
  let latest: [string, number, boolean] | null = null;
  for (const entry of signals) {
    if (entry[0] > date) break;
    latest = entry;
  }
  if (!latest) return null;
  const ageDays = (Date.parse(date) - Date.parse(latest[0])) / 86_400_000;
  if (ageDays > SIGNAL_FRESH_DAYS || !latest[2]) return null;
  return latest[1];
}

function averageTurnover(points: [string, number, number][], at: number): number {
  const recent = points.slice(Math.max(0, at - TURNOVER_DAYS + 1), at + 1);
  if (recent.length === 0) return 0;
  return recent.reduce((sum, [, close, volume]) => sum + close * volume, 0) / recent.length;
}

// ---- Calendar ----

// The rebalance days: the first trading day of each month (or every third month).
export function rebalanceDates(dates: string[], firstAllowed: string, every: RebalanceEvery): string[] {
  const stepMonths = every === 'monthly' ? 1 : 3;
  const picked: string[] = [];
  let lastMonthIndex: number | null = null;
  for (const date of dates) {
    if (date < firstAllowed) continue;
    const monthIndex = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
    if (lastMonthIndex === null || monthIndex - lastMonthIndex >= stepMonths) {
      picked.push(date);
      lastMonthIndex = monthIndex;
    }
  }
  return picked;
}

// ---- Simulation ----

interface StockState {
  series: StockSeries;
  cursor: number; // index of the latest point on or before the current date
}

function advance(state: StockState, date: string): void {
  while (state.cursor + 1 < state.series.points.length && state.series.points[state.cursor + 1][0] <= date) state.cursor += 1;
}

function priceOf(state: StockState, date: string): number | null {
  if (state.cursor < 0 || state.series.points[state.cursor][0] > date) return null;
  return state.series.points[state.cursor][1];
}

function scoreFor(strategy: StrategyKey, state: StockState, dividends: [string, number][], signals: [string, number, boolean][]): number | null {
  const { points } = state.series;
  const at = state.cursor;
  if (at < 0) return null;
  if (strategy === 'ai_signals') return signalScore(signals, points[at][0]);
  if (strategy === 'momentum') return momentumScore(points, at);
  if (strategy === 'trend') return trendScore(points, at);
  if (strategy === 'low_volatility') return lowVolatilityScore(points, at);
  return dividendYieldScore(points, at, dividends);
}

export function runBacktest(input: BacktestInput): BacktestResult | null {
  const feeRate = input.feeRate ?? TYPICAL_FEE_RATE;
  const strategy = STRATEGIES.find((item) => item.key === input.strategy) ?? STRATEGIES[0];
  const calendar = input.aspi.length > 0 ? input.aspi.map(([date]) => date) : Array.from(new Set(input.stocks.flatMap((stock) => stock.points.map(([date]) => date)))).sort();
  if (calendar.length <= strategy.lookbackDays) return null;

  let firstAllowed = calendar[strategy.lookbackDays];
  if (input.strategy === 'ai_signals') {
    // Only from the first saved signal: before that the rule had nothing to go on.
    const firstSignal = Array.from(input.signals?.values() ?? []).reduce<string | null>((first, list) => (list[0] && (!first || list[0][0] < first) ? list[0][0] : first), null);
    if (!firstSignal) return null;
    if (firstSignal > firstAllowed) firstAllowed = firstSignal;
  }
  const rebalances = rebalanceDates(calendar, firstAllowed, input.rebalance);
  if (rebalances.length === 0) return null;
  const startDate = rebalances[0];
  const rebalanceSet = new Set(rebalances);

  const states: StockState[] = input.stocks.map((series) => ({ series, cursor: -1 }));
  const shares = new Map<number, number>();
  let cash = input.capitalRs;
  let feesRs = 0;
  let dividendsRs = 0;
  let peak = input.capitalRs;
  let maxDrawdownPct = 0;
  const aspiByDate = new Map(input.aspi);
  const aspiStart = aspiByDate.get(startDate) ?? null;
  const points: BacktestPoint[] = [];
  const rebalanceLog: Rebalance[] = [];

  for (const date of calendar) {
    if (date < startDate) {
      for (const state of states) advance(state, date);
      continue;
    }
    for (const state of states) advance(state, date);

    // Dividends on the ex-date, after withholding tax.
    for (const state of states) {
      const held = shares.get(state.series.stockId) ?? 0;
      if (held <= 0) continue;
      for (const [exDate, amount] of input.dividends.get(state.series.stockId) ?? []) {
        if (exDate !== date) continue;
        const received = held * amount * (1 - DIVIDEND_TAX_PCT / 100);
        cash += received;
        dividendsRs += received;
      }
    }

    const valueOfHoldings = () =>
      states.reduce((sum, state) => sum + (shares.get(state.series.stockId) ?? 0) * (priceOf(state, date) ?? 0), 0);

    if (rebalanceSet.has(date)) {
      const total = cash + valueOfHoldings();
      const positionRs = total / input.topN;
      const neededTurnover = positionRs / (LIQUIDITY_TRADE_DAYS * LIQUIDITY_SHARE_OF_VOLUME);
      const scored = states
        .map((state) => ({
          state,
          score: scoreFor(input.strategy, state, input.dividends.get(state.series.stockId) ?? [], input.signals?.get(state.series.stockId) ?? []),
        }))
        .filter((item): item is { state: StockState; score: number } => item.score !== null && priceOf(item.state, date) !== null)
        .sort((a, b) => b.score - a.score);
      const picks: StockState[] = [];
      let skippedThin = 0;
      for (const item of scored) {
        if (picks.length >= input.topN) break;
        if (averageTurnover(item.state.series.points, item.state.cursor) < neededTurnover) {
          skippedThin += 1;
          continue;
        }
        picks.push(item.state);
      }

      // Sell what is no longer wanted, then bring each pick to an equal share. Fees on every rupee traded.
      const pickedIds = new Set(picks.map((state) => state.series.stockId));
      let tradeFees = 0;
      for (const state of states) {
        const held = shares.get(state.series.stockId) ?? 0;
        if (held <= 0 || pickedIds.has(state.series.stockId)) continue;
        const proceeds = held * (priceOf(state, date) ?? 0);
        tradeFees += proceeds * feeRate;
        cash += proceeds * (1 - feeRate);
        shares.delete(state.series.stockId);
      }
      const target = picks.length > 0 ? (cash + valueOfHoldings()) / picks.length : 0;
      for (const state of picks) {
        const price = priceOf(state, date) as number;
        const currentRs = (shares.get(state.series.stockId) ?? 0) * price;
        const tradeRs = target - currentRs;
        if (tradeRs < 0) {
          const sold = -tradeRs;
          tradeFees += sold * feeRate;
          cash += sold * (1 - feeRate);
          shares.set(state.series.stockId, target / price);
        }
      }
      for (const state of picks) {
        const price = priceOf(state, date) as number;
        const currentRs = (shares.get(state.series.stockId) ?? 0) * price;
        const wanted = Math.min(target - currentRs, cash / (1 + feeRate));
        if (wanted <= 0) continue;
        tradeFees += wanted * feeRate;
        cash -= wanted * (1 + feeRate);
        shares.set(state.series.stockId, (shares.get(state.series.stockId) ?? 0) + wanted / price);
      }
      feesRs += tradeFees;
      rebalanceLog.push({ date, picks: picks.map((state) => state.series.symbol), feesRs: tradeFees, skippedThin });
    }

    const value = cash + valueOfHoldings();
    peak = Math.max(peak, value);
    maxDrawdownPct = Math.min(maxDrawdownPct, (value / peak - 1) * 100);
    const aspiToday = aspiByDate.get(date) ?? null;
    points.push({
      date,
      value,
      portfolioPct: (value / input.capitalRs - 1) * 100,
      aspiPct: aspiStart && aspiToday ? (aspiToday / aspiStart - 1) * 100 : null,
    });
  }

  const last = points[points.length - 1];
  const days = Math.round((Date.parse(last.date) - Date.parse(startDate)) / 86_400_000);
  const growth = last.value / input.capitalRs;
  return {
    startDate,
    endDate: last.date,
    days,
    points,
    rebalances: rebalanceLog,
    finalValueRs: last.value,
    totalReturnPct: (growth - 1) * 100,
    aspiReturnPct: last.aspiPct,
    yearlyReturnPct: days >= MIN_DAYS_FOR_YEARLY_RATE ? (Math.pow(growth, DAYS_PER_YEAR / days) - 1) * 100 : null,
    maxDrawdownPct,
    feesRs,
    dividendsRs,
  };
}
