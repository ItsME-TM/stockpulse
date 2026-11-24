// Unusual activity detectors (rules only, no LLM, no database). Each one looks at a stock's recent
// daily bars (oldest first, today last) and says in plain words what looks unusual.
import { DailyBar } from '@/lib/db/history';

export type ActivityType = 'volume_spike' | 'accumulation' | 'large_trades' | 'breakout';
export type Severity = 'medium' | 'high';

export interface ActivityFinding {
  type: ActivityType;
  severity: Severity;
  value: number;
  baseline: number;
  reason: string;
}

export const MIN_HISTORY_BARS = 10; // stocks with less history are skipped (not enough to know what "normal" is)
const BASELINE_BARS = 20;
// Ignore tiny days: 500 shares can be "5x normal" in an illiquid stock and still mean nothing.
export const MIN_TURNOVER_LKR = 1_000_000;

const VOLUME_SPIKE_MEDIUM = 3;
const VOLUME_SPIKE_HIGH = 5;

const ACCUMULATION_DAYS = 5;
const ACCUMULATION_MIN_UP_DAYS = 4;
const ACCUMULATION_VOLUME_RATIO = 1.5;
const ACCUMULATION_HIGH_GAIN_PCT = 10;

const LARGE_TRADE_MEDIUM = 3;
const LARGE_TRADE_HIGH = 6;
const LARGE_TRADE_MIN_TRADES = 5;

const BREAKOUT_VOLUME_RATIO = 2;
const BREAKOUT_HIGH_VOLUME_RATIO = 4;

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// The bars before today, at most BASELINE_BARS of them.
function baselineBars(bars: DailyBar[]): DailyBar[] {
  return bars.slice(Math.max(0, bars.length - 1 - BASELINE_BARS), bars.length - 1);
}

export function averageVolume(bars: DailyBar[]): number | null {
  return average(bars.map((bar) => bar.volume ?? 0));
}

export function averageTurnover(bars: DailyBar[]): number | null {
  return average(bars.map((bar) => bar.turnover ?? 0));
}

export function percentMove(bars: DailyBar[], days: number): number | null {
  if (bars.length <= days) return null;
  const before = bars[bars.length - 1 - days].close;
  const now = bars[bars.length - 1].close;
  if (!before) return null;
  return ((now - before) / before) * 100;
}

export function volumeSpike(bars: DailyBar[]): ActivityFinding | null {
  const today = bars[bars.length - 1];
  const normalVolume = averageVolume(baselineBars(bars));
  if (!today?.volume || !normalVolume) return null;
  if ((today.turnover ?? 0) < MIN_TURNOVER_LKR) return null;

  const ratio = today.volume / normalVolume;
  if (ratio < VOLUME_SPIKE_MEDIUM) return null;
  return {
    type: 'volume_spike',
    severity: ratio >= VOLUME_SPIKE_HIGH ? 'high' : 'medium',
    value: round1(ratio),
    baseline: Math.round(normalVolume),
    reason: `${round1(ratio)}x more shares traded than a normal day (${today.volume.toLocaleString('en-LK')} vs about ${Math.round(normalVolume).toLocaleString('en-LK')}).`,
  };
}

// Several up-days in a row on higher-than-normal volume: someone may be buying quietly, bit by bit.
export function accumulation(bars: DailyBar[]): ActivityFinding | null {
  if (bars.length < ACCUMULATION_DAYS + MIN_HISTORY_BARS) return null;
  const recent = bars.slice(-ACCUMULATION_DAYS);
  const before = bars.slice(Math.max(0, bars.length - ACCUMULATION_DAYS - BASELINE_BARS), bars.length - ACCUMULATION_DAYS);

  let upDays = 0;
  for (let index = 0; index < recent.length; index++) {
    const previousClose = index === 0 ? before[before.length - 1].close : recent[index - 1].close;
    if (recent[index].close > previousClose) upDays += 1;
  }
  if (upDays < ACCUMULATION_MIN_UP_DAYS) return null;

  const recentVolume = averageVolume(recent);
  const normalVolume = averageVolume(before);
  const recentTurnover = averageTurnover(recent) ?? 0;
  if (!recentVolume || !normalVolume || recentTurnover < MIN_TURNOVER_LKR) return null;
  const ratio = recentVolume / normalVolume;
  if (ratio < ACCUMULATION_VOLUME_RATIO) return null;

  const gain = percentMove(bars, ACCUMULATION_DAYS) ?? 0;
  return {
    type: 'accumulation',
    severity: gain >= ACCUMULATION_HIGH_GAIN_PCT ? 'high' : 'medium',
    value: round1(gain),
    baseline: round1(ratio),
    reason: `Price rose on ${upDays} of the last ${ACCUMULATION_DAYS} days (${round1(gain)}% in total) with ${round1(ratio)}x normal volume. Someone may be buying steadily.`,
  };
}

// Average rupees per trade far above normal: few, big orders usually mean institutions or big investors.
export function largeTrades(bars: DailyBar[]): ActivityFinding | null {
  const today = bars[bars.length - 1];
  if (!today?.turnover || !today.trades || today.trades < LARGE_TRADE_MIN_TRADES) return null;
  if (today.turnover < MIN_TURNOVER_LKR) return null;

  const pastSizes = baselineBars(bars)
    .filter((bar) => bar.turnover && bar.trades)
    .map((bar) => (bar.turnover as number) / (bar.trades as number));
  const normalSize = average(pastSizes);
  if (!normalSize) return null;

  const todaySize = today.turnover / today.trades;
  const ratio = todaySize / normalSize;
  if (ratio < LARGE_TRADE_MEDIUM) return null;
  return {
    type: 'large_trades',
    severity: ratio >= LARGE_TRADE_HIGH ? 'high' : 'medium',
    value: round1(ratio),
    baseline: Math.round(normalSize),
    reason: `Each trade was ${round1(ratio)}x bigger than usual (about Rs ${Math.round(todaySize).toLocaleString('en-LK')} per trade vs Rs ${Math.round(normalSize).toLocaleString('en-LK')}). Big players may be active.`,
  };
}

// Closed above its highest close of the last 20 days, on strong volume.
export function breakout(bars: DailyBar[]): ActivityFinding | null {
  const today = bars[bars.length - 1];
  const before = baselineBars(bars);
  if (!today?.volume || before.length < MIN_HISTORY_BARS) return null;
  if ((today.turnover ?? 0) < MIN_TURNOVER_LKR) return null;

  const highestClose = Math.max(...before.map((bar) => bar.close));
  const normalVolume = averageVolume(before);
  if (!normalVolume || today.close <= highestClose) return null;

  const ratio = today.volume / normalVolume;
  if (ratio < BREAKOUT_VOLUME_RATIO) return null;
  return {
    type: 'breakout',
    severity: ratio >= BREAKOUT_HIGH_VOLUME_RATIO ? 'high' : 'medium',
    value: today.close,
    baseline: highestClose,
    reason: `Closed at Rs ${today.close}, above its highest price of the last ${before.length} days (Rs ${highestClose}), on ${round1(ratio)}x normal volume.`,
  };
}

export function detectActivity(bars: DailyBar[]): ActivityFinding[] {
  if (bars.length < MIN_HISTORY_BARS + 1) return [];
  const findings = [volumeSpike(bars), accumulation(bars), largeTrades(bars), breakout(bars)];
  return findings.filter((finding): finding is ActivityFinding => finding !== null);
}
