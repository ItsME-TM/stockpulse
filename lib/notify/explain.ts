// Turns a stored stock_analysis row into plain sentences: what the signal is, how the score was built,
// what the confidence % means, and why. Used by the Telegram digest and the stock page.
import { splitAction } from './action';
import { DEFAULT_THRESHOLDS, liquidityCap, readThresholds, SignalThresholds, THIN_COVERAGE_ARTICLES } from '@/lib/scoring/scores';

// Analyses saved before the self-calibration stored its weights used these fixed ones.
const OLD_TECHNICAL_WEIGHT = 0.45;
const OLD_NEWS_WEIGHT = 0.35;
const OLD_MARKET_WEIGHT = 0.2;

export interface AnalysisForExplain {
  symbol: string;
  name: string;
  signal: string;
  previousSignal?: string | null;
  confidence: number | null;
  final_score: number | null;
  quant_score: number | null;
  action_for_holder: string | null;
  action_for_new_buyer: string | null;
  model: string | null;
  inputs_snapshot: any;
  isHolding: boolean;
}

export interface ScorePart {
  label: string;
  points: number;
}

export interface Explanation {
  symbol: string;
  name: string;
  signal: string;
  signalLabel: string;
  changed: boolean;
  previousSignal: string | null;
  score: number;
  priceLine: string | null;
  price: number | null;
  position: PositionSummary | null; // your shares and profit or loss, when you hold it
  scoreParts: ScorePart[];
  zoneLine: string;
  confidencePercent: number;
  confidenceLine: string;
  confidenceWord: string; // Low, Medium or High
  reasons: string[];
  action: string;
  // The same advice in short lines, for Telegram.
  shortAction: string;
  shortWhy: string | null;
  sellIf: string | null;
  closeTo: string | null; // "Close to BUY: needs 5 more points."
}

export interface PositionSummary {
  quantity: number;
  pnlPct: number;
  pnlRs: number;
}

export const SIGNAL_LABELS: Record<string, string> = {
  STRONG_BUY: 'STRONG BUY',
  BUY: 'BUY',
  HOLD: 'HOLD',
  SELL: 'SELL',
  STRONG_SELL: 'STRONG SELL',
};

const DEFAULT_ACTIONS: Record<string, string> = {
  STRONG_BUY: 'Signals are clearly positive. If it fits your plan, this could be a time to add, in small steps.',
  BUY: 'Signals lean positive. Consider adding only if it fits your plan and budget.',
  HOLD: 'No strong reason to buy more or to sell. Keep it and check again later.',
  SELL: 'Signals lean negative. Consider reducing your position or setting a stop-loss price.',
  STRONG_SELL: 'Signals are clearly negative. Think about selling or protecting your position with a stop-loss.',
};

const LOW_CONFIDENCE = 0.4;
const MEDIUM_CONFIDENCE = 0.6;
const RSI_OVERBOUGHT = 70;
const RSI_OVERSOLD = 30;
const HIGH_VOLUME_RATIO = 1.5;
const NEWS_POSITIVE = 0.15;
const NEWS_NEGATIVE = -0.15;
const MOOD_NOTABLE = 0.3;
const AI_NOTABLE_POINTS = 3;
const CLOSE_POINTS = 5;
const SHORT_ACTION_CHARS = 80;

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function signed(value: number, digits = 0): string {
  const rounded = Number(value.toFixed(digits));
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(digits)}`;
}

function percentText(value: number | null): string {
  return value === null ? '-' : `${signed(value, 1)}%`;
}

function rupees(value: number): string {
  return `Rs ${value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// "Score -24: SELL zone (-20 or lower) ..." in words, including how far it is from the next zone.
// thresholds: the levels used that day (learned from past results); older analyses used the defaults.
export function zoneDescription(score: number, thresholds: SignalThresholds = DEFAULT_THRESHOLDS): string {
  const { buy, strongBuy, sell, strongSell } = thresholds;
  const rounded = Math.trunc(score); // trunc, not round: 19.6 is still HOLD, so it must not read as 20
  if (rounded >= strongBuy) return `${rounded} is in the STRONG BUY zone (+${strongBuy} or higher).`;
  if (rounded >= buy) {
    return `${rounded} is in the BUY zone (+${buy} to +${strongBuy - 1}). It drops back to HOLD below +${buy}.`;
  }
  if (rounded <= -strongSell) return `${rounded} is in the STRONG SELL zone (-${strongSell} or lower).`;
  if (rounded <= -sell) {
    return `${rounded} is in the SELL zone (-${sell} to -${strongSell - 1}). It goes back to HOLD above -${sell}.`;
  }
  const toBuy = buy - rounded;
  const toSell = rounded + sell;
  return `${rounded} is in the HOLD zone (-${sell - 1} to +${buy - 1}). It needs ${toBuy} more points to become BUY, or to fall ${toSell} points to become SELL.`;
}

export function confidenceWord(confidence: number | null): string {
  if ((confidence ?? 0) < LOW_CONFIDENCE) return 'Low';
  return (confidence ?? 0) < MEDIUM_CONFIDENCE ? 'Medium' : 'High';
}

// Only for a HOLD that is nearly a BUY or SELL; anything further away is not worth a line.
export function closeToChange(score: number, thresholds: SignalThresholds = DEFAULT_THRESHOLDS): string | null {
  const rounded = Math.trunc(score);
  if (rounded >= thresholds.buy || rounded <= -thresholds.sell) return null;
  const points = (count: number) => `${count} more point${count === 1 ? '' : 's'}`;
  const toBuy = thresholds.buy - rounded;
  const toSell = rounded + thresholds.sell;
  if (toBuy <= CLOSE_POINTS && toBuy <= toSell) return `Close to BUY: needs ${points(toBuy)}.`;
  if (toSell <= CLOSE_POINTS) return `Close to SELL: ${points(toSell)} down.`;
  return null;
}

export function confidenceDescription(confidence: number | null, articlesIn14Days: number, avgTurnoverRs: number | null = null): string {
  const percent = Math.round((confidence ?? 0) * 100);
  let meaning = 'fairly sure, but still check the news yourself';
  if ((confidence ?? 0) < LOW_CONFIDENCE) meaning = 'low, so treat this as a weak hint, not a decision';
  else if ((confidence ?? 0) < MEDIUM_CONFIDENCE) meaning = 'medium, so the signals point one way but not strongly';

  let line = `Confidence ${percent}% (how sure the app is): ${meaning}.`;
  if (articlesIn14Days < THIN_COVERAGE_ARTICLES) {
    line += ` Only ${articlesIn14Days} news article(s) in 14 days, so confidence is capped at 50%.`;
  }
  const cap = liquidityCap(avgTurnoverRs);
  if (cap !== null && avgTurnoverRs !== null) {
    line += ` Only about Rs ${(avgTurnoverRs / 1e6).toFixed(1)} m trades per day, so a few trades can move the price: confidence is capped at ${Math.round(cap * 100)}%.`;
  }
  return line;
}

// The score is technical (chart) + news + market mood + company facts, then a small AI correction. Same maths as lib/scoring/scores.ts.
export function scoreParts(snapshot: any, finalScore: number, quantScore: number): ScorePart[] {
  const scores = snapshot?.computed_scores ?? {};
  const technical = toNumber(scores.technical_score) ?? 0;
  const news = toNumber(scores.news_score) ?? 0;
  const mood = toNumber(scores.market_mood) ?? 0;
  const facts = toNumber(scores.facts_score);
  // The weights used that day (tuned by the self-calibration); older analyses used the old three-part defaults.
  const weights = scores.weights ?? {};
  const technicalWeight = toNumber(weights.technical) ?? OLD_TECHNICAL_WEIGHT;
  const newsWeight = toNumber(weights.news) ?? OLD_NEWS_WEIGHT;
  const marketWeight = toNumber(weights.market) ?? OLD_MARKET_WEIGHT;
  const factsWeight = toNumber(weights.facts) ?? 0;
  const parts: ScorePart[] = [
    { label: 'chart trend', points: Math.round(technicalWeight * technical) },
    { label: 'company news', points: Math.round(newsWeight * news * 100) },
    { label: 'market mood', points: Math.round(marketWeight * mood * 100) },
  ];
  if (facts !== null && factsWeight > 0) parts.push({ label: 'company facts', points: Math.round(factsWeight * facts * 100) });
  const aiAdjustment = Math.round(finalScore - quantScore);
  if (aiAdjustment !== 0) parts.push({ label: 'AI review', points: aiAdjustment });
  return parts;
}

function trendReason(close: number | null, sma20: number | null, sma50: number | null): string | null {
  if (close === null || sma20 === null || sma50 === null) return null;
  const above20 = close > sma20;
  const above50 = close > sma50;
  const averages = `(20-day average ${rupees(sma20)}, 50-day average ${rupees(sma50)})`;
  if (above20 && above50) return `Trend is UP: the price is above its 20-day and 50-day average prices ${averages}.`;
  if (!above20 && !above50) return `Trend is DOWN: the price is below its 20-day and 50-day average prices ${averages}.`;
  if (above20) return `Short-term bounce inside a downtrend: above the 20-day average but still below the 50-day average ${averages}.`;
  return `Short-term dip inside an uptrend: below the 20-day average but still above the 50-day average ${averages}.`;
}

function technicalReasons(snapshot: any): string[] {
  const reasons: string[] = [];
  const indicators = snapshot?.indicators ?? {};
  const price = snapshot?.price ?? {};
  const close = toNumber(price.last_close);

  const trend = trendReason(close, toNumber(indicators.sma20), toNumber(indicators.sma50));
  if (trend) reasons.push(trend);

  const macd = toNumber(indicators.macd);
  const macdSignal = toNumber(indicators.macd_signal);
  if (macd !== null && macdSignal !== null) {
    reasons.push(macd > macdSignal ? 'Momentum: buyers have been stronger than sellers lately.' : 'Momentum: sellers have been stronger than buyers lately.');
  }

  const rsi = toNumber(indicators.rsi14);
  if (rsi !== null && rsi > RSI_OVERBOUGHT) reasons.push(`It rose very fast (RSI ${Math.round(rsi)} out of 100), so it may cool down soon.`);
  if (rsi !== null && rsi < RSI_OVERSOLD) reasons.push(`It fell very fast (RSI ${Math.round(rsi)} out of 100), so a bounce is possible.`);

  const volumeRatio = toNumber(indicators.vol_ratio_20d);
  if (volumeRatio !== null && volumeRatio > HIGH_VOLUME_RATIO) {
    reasons.push(`Trading volume is ${volumeRatio.toFixed(1)}x a normal day, which makes the recent move more meaningful.`);
  }

  const stock20d = toNumber(price.change_20d_pct);
  const market20d = toNumber(price.aspi_change_20d_pct);
  if (stock20d !== null && market20d !== null) {
    const comparison = stock20d > market20d ? 'better than' : 'worse than';
    reasons.push(`Last 20 days: the stock moved ${percentText(stock20d)} while the whole market moved ${percentText(market20d)} (${comparison} the market).`);
  }
  return reasons;
}

function countArticles(snapshot: any): number {
  const recent = Array.isArray(snapshot?.news_last_3_days) ? snapshot.news_last_3_days.length : 0;
  const mid = Array.isArray(snapshot?.news_days_4_to_14) ? snapshot.news_days_4_to_14.length : 0;
  return recent + mid;
}

function newsReason(snapshot: any): string {
  const articles = countArticles(snapshot);
  const newsScore = toNumber(snapshot?.computed_scores?.news_score) ?? 0;
  if (articles === 0) return 'No news about this company in the last 14 days, so the score relies on the chart and the market mood.';

  let tone = 'mixed or neutral';
  if (newsScore >= NEWS_POSITIVE) tone = 'mostly positive';
  if (newsScore <= NEWS_NEGATIVE) tone = 'mostly negative';
  const latest = Array.isArray(snapshot?.news_last_3_days) ? snapshot.news_last_3_days[0] : null;
  const latestText = latest?.title ? ` Latest: "${String(latest.title).slice(0, 120)}".` : '';
  return `News: ${articles} article(s) in 14 days, ${tone}.${latestText}`;
}

function moodReason(snapshot: any): string | null {
  const mood = toNumber(snapshot?.computed_scores?.market_mood) ?? 0;
  if (mood <= -MOOD_NOTABLE) return 'The whole market is in a negative mood right now, which pulls every stock\'s score down.';
  if (mood >= MOOD_NOTABLE) return 'The whole market is in a positive mood right now, which lifts every stock\'s score.';
  return null;
}

function macroReason(snapshot: any): string | null {
  const exposure = snapshot?.macro_exposure;
  const events: string[] = Array.isArray(exposure?.events) ? exposure.events : [];
  if (events.length === 0 || exposure?.overall === 'Neutral') return null;
  // Stored as "+ Event (date): why" / "- Event (date): why"; the sign is already said by the headwind/tailwind word.
  const readable = events.slice(0, 2).map((event) => event.replace(/^[+-]\s*/, ''));
  return `Economy: ${exposure.overall.toLowerCase()} for this sector. ${readable.join('; ')}.`;
}

function priceLine(snapshot: any): string | null {
  const price = snapshot?.price ?? {};
  const close = toNumber(price.last_close);
  if (close === null) return null;
  let line = `Price ${rupees(close)} (1 day ${percentText(toNumber(price.change_1d_pct))}, 20 days ${percentText(toNumber(price.change_20d_pct))}).`;
  const position = snapshot?.your_position;
  const pnl = toNumber(position?.unrealized_pnl_pct);
  const cost = toNumber(position?.avg_cost);
  if (pnl !== null && cost !== null) {
    line += ` You are ${pnl >= 0 ? 'UP' : 'DOWN'} ${Math.abs(pnl).toFixed(1)}% on your buy price of ${rupees(cost)}.`;
  }
  return line;
}

function positionSummary(snapshot: any): PositionSummary | null {
  const close = toNumber(snapshot?.price?.last_close);
  const quantity = toNumber(snapshot?.your_position?.quantity);
  const cost = toNumber(snapshot?.your_position?.avg_cost);
  const pnlPct = toNumber(snapshot?.your_position?.unrealized_pnl_pct);
  if (close === null || quantity === null || cost === null || pnlPct === null) return null;
  return { quantity, pnlPct, pnlRs: (close - cost) * quantity };
}

function joinWords(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

// The main reasons in one sentence: "The trend is up, but the whole market is weak and few shares trade each day."
// Used when the AI's advice has no "Why:" of its own.
function shortWhy(snapshot: any): string | null {
  const good: string[] = [];
  const bad: string[] = [];
  const close = toNumber(snapshot?.price?.last_close);
  const sma20 = toNumber(snapshot?.indicators?.sma20);
  const sma50 = toNumber(snapshot?.indicators?.sma50);
  if (close !== null && sma20 !== null && sma50 !== null) {
    if (close > sma20 && close > sma50) good.push('the trend is up');
    else if (close <= sma20 && close <= sma50) bad.push('the trend is down');
  }
  const scores = snapshot?.computed_scores ?? {};
  const news = countArticles(snapshot) > 0 ? toNumber(scores.news_score) ?? 0 : 0;
  if (news >= NEWS_POSITIVE) good.push('company news is mostly good');
  if (news <= NEWS_NEGATIVE) bad.push('company news is mostly bad');
  const mood = toNumber(scores.market_mood) ?? 0;
  if (mood >= MOOD_NOTABLE) good.push('the whole market is strong');
  if (mood <= -MOOD_NOTABLE) bad.push('the whole market is weak');
  if (liquidityCap(toNumber(scores.avg_turnover_rs)) !== null) bad.push('few shares trade each day');

  const sentence = good.length > 0 && bad.length > 0 ? `${joinWords(good)}, but ${joinWords(bad)}` : joinWords([...good, ...bad]);
  return sentence ? `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.` : null;
}

export function explainAnalysis(row: AnalysisForExplain): Explanation {
  const snapshot = row.inputs_snapshot ?? {};
  // Shown as a whole number. trunc keeps it in the same zone as the signal (19.6 is HOLD, not 20).
  const score = Math.trunc(toNumber(row.final_score) ?? 0);
  const quant = toNumber(row.quant_score) ?? score;
  const parts = scoreParts(snapshot, score, quant);

  const reasons = [...technicalReasons(snapshot), newsReason(snapshot)];
  const mood = moodReason(snapshot);
  if (mood) reasons.push(mood);
  const macro = macroReason(snapshot);
  if (macro) reasons.push(macro);
  const aiPart = parts.find((part) => part.label === 'AI review');
  if (aiPart && Math.abs(aiPart.points) >= AI_NOTABLE_POINTS) {
    reasons.push(`The AI reviewer moved the score by ${signed(aiPart.points)} after reading the news and numbers.`);
  }

  const aiAction = row.isHolding ? row.action_for_holder : row.action_for_new_buyer;
  const usedAi = row.model !== 'quant-only' && aiAction;
  const action = usedAi ? String(aiAction) : DEFAULT_ACTIONS[row.signal] ?? DEFAULT_ACTIONS.HOLD;
  const short = splitAction(action);
  const thresholds = readThresholds(snapshot?.computed_scores?.thresholds);
  const previous = row.previousSignal ?? null;

  return {
    symbol: row.symbol,
    name: row.name,
    signal: row.signal,
    signalLabel: SIGNAL_LABELS[row.signal] ?? row.signal,
    changed: Boolean(previous && previous !== row.signal),
    previousSignal: previous,
    score,
    priceLine: priceLine(snapshot),
    price: toNumber(snapshot?.price?.last_close),
    position: row.isHolding ? positionSummary(snapshot) : null,
    scoreParts: parts,
    zoneLine: zoneDescription(score, thresholds),
    confidencePercent: Math.round((row.confidence ?? 0) * 100),
    confidenceLine: confidenceDescription(row.confidence, countArticles(snapshot), toNumber(snapshot?.computed_scores?.avg_turnover_rs)),
    confidenceWord: confidenceWord(row.confidence),
    reasons,
    action,
    shortAction: short.action,
    // Long advice already carries its own reasons, so a second line of them would only repeat it.
    shortWhy: short.why ?? (short.action.length <= SHORT_ACTION_CHARS ? shortWhy(snapshot) : null),
    sellIf: short.sellIf,
    closeTo: row.signal === 'HOLD' ? closeToChange(score, thresholds) : null,
  };
}

// "Score -24 (scale -100 to +100), made up of: chart trend -9, company news +3, market mood -10, AI review -8"
// The parts are rounded, so they can add up to 1 point away from the score.
export function scoreSentence(explanation: Explanation): string {
  const parts = explanation.scoreParts.map((part) => `${part.label} ${signed(part.points)}`).join(', ');
  return `Score ${signed(explanation.score)} (scale -100 to +100), made up of: ${parts}.`;
}
