// Builds the Telegram morning brief / evening digest as plain-language text blocks, then packs them into
// messages under Telegram's size limit. No database access here, so it is easy to test.
import { WHALES_NOTE } from '@/lib/whales/alerts';
import { FOOTPRINT_NOTE } from '@/lib/whales/footprints';
import { formatNumber } from '@/lib/db/queries';
import { bold, bullet, field, italic, section, title } from '@/lib/telegram/layout';
import { activityEntry, groupByStock, StockActivity } from './activity-text';
import { Explanation, SIGNAL_LABELS } from './explain';
import { RESULTS_NOTE } from '@/lib/fundamentals/results';

export const TELEGRAM_SAFE_CHARS = 3800;

export interface DigestBrief {
  headline: string | null;
  summary: string | null;
  mood: string | null;
}

export interface DigestMacroEvent {
  label: string;
  date: string;
  helps: string[]; // sector names
  hurts: string[];
  yourStocksHelped: string[];
  yourStocksHurt: string[];
}

export interface DigestActivity {
  key: string; // one per stock, signal type and trading day: remembers what was already sent
  type: string; // volume_spike, accumulation, large_trades, breakout or disclosure_*
  tradeDate: string;
  symbol: string;
  name: string;
  label: string;
  reason: string;
  severity: string;
  value?: number | null; // how many times normal (volume and trade size)
  priceMove5dPct?: number | null;
  riskLevel: string | null;
  riskReasons: string[];
  isTracked: boolean;
}

export interface DigestInput {
  mode: 'morning' | 'evening';
  date: string;
  brief: DigestBrief | null;
  holdings: Explanation[];
  watchlist: Explanation[];
  macroEvents: DigestMacroEvent[];
  activity: DigestActivity[];
  brokenRules?: string[]; // plain sentences, one per breach (lib/rules)
  comingUp?: { date: string; text: string }[]; // dividends / AGMs in the next few days (lib/events)
  directorDealings?: { yours: string[]; market: string[] }; // plain sentences (lib/directors)
  newResults?: string[]; // one text per newly read quarterly report of your stocks (lib/fundamentals/results)
  maturities?: string[]; // FDs / T-bills / bonds maturing within a week (lib/wealth)
  whaleMoves?: string[]; // investors you follow: new top-20 list changes and director dealings (lib/whales/alerts)
  footprints?: string[]; // unusual trading in stocks investors you follow hold, or are tied to (lib/whales/footprints)
  healthProblems?: string[]; // jobs failing, stale prices ... (lib/health); only sent when something is wrong
  breadth?: string | null; // one line: how many stocks rose vs fell, above their averages (lib/market/breadth)
  connected?: string[]; // news at companies tied to your holdings (lib/connections)
}

const MOOD_ICONS: Record<string, string> = { bullish: '🟢', neutral: '⚪', bearish: '🔴' };
const MOOD_WORDS: Record<string, string> = {
  bullish: 'POSITIVE (more buyers than sellers)',
  neutral: 'MIXED (no clear direction)',
  bearish: 'NEGATIVE (more sellers than buyers)',
};
// Same colour-blind-safe idea as the app: blue = buy side, orange = sell side.
const SIGNAL_ICONS: Record<string, string> = { STRONG_BUY: '🔵🔵', BUY: '🔵', HOLD: '⚪', SELL: '🟠', STRONG_SELL: '🟠🟠' };
const SIGNAL_ORDER: Record<string, number> = { STRONG_SELL: 0, SELL: 1, STRONG_BUY: 2, BUY: 3, HOLD: 4 };
const DISCLAIMER = 'This is an AI research aid, not financial advice. Check the news yourself before you trade.';
const MAX_MARKET_WIDE_ACTIVITY = 5;

const HOLDINGS_NOTE = 'Full scores and reasons are on each stock page in the app.';

function briefBlock(input: DigestInput): string {
  const title = input.mode === 'morning' ? `☀️ StockPulse morning brief, ${input.date}` : `🌙 StockPulse evening digest, ${input.date}`;
  if (!input.brief) return `${title}\n\nNo market brief yet today.`;
  const mood = input.brief.mood ?? 'neutral';
  return [
    title,
    '',
    `${MOOD_ICONS[mood] ?? '⚪'} Market mood: ${MOOD_WORDS[mood] ?? mood.toUpperCase()}`,
    input.brief.headline ?? '',
    '',
    input.brief.summary ?? '',
  ].join('\n');
}

// Sent by the evening catch-up pass when the brief was saved only after the digest had gone out without it.
export function lateBriefMessage(date: string, brief: DigestBrief): string {
  const mood = brief.mood ?? 'neutral';
  return [
    `🌙 StockPulse market brief, ${date}`,
    '',
    `${MOOD_ICONS[mood] ?? '⚪'} Market mood: ${MOOD_WORDS[mood] ?? mood.toUpperCase()}`,
    brief.headline ?? '',
    '',
    brief.summary ?? '',
    '',
    'This came after the evening digest, which went out before the brief was ready.',
  ].join('\n');
}

// Changed signals first (they need attention), then sells, buys, holds.
export function sortForDigest(explanations: Explanation[]): Explanation[] {
  return [...explanations].sort((a, b) => {
    if (a.changed !== b.changed) return a.changed ? -1 : 1;
    const order = (SIGNAL_ORDER[a.signal] ?? 9) - (SIGNAL_ORDER[b.signal] ?? 9);
    if (order !== 0) return order;
    return a.score - b.score;
  });
}

function signedPosition(explanation: Explanation): string | null {
  const position = explanation.position;
  if (!position) return null;
  const shares = `your ${formatNumber(position.quantity, 0)} shares`;
  const pct = formatNumber(Math.abs(position.pnlPct), 1);
  if (Number(position.pnlPct.toFixed(1)) === 0) return `▪️ You're level on ${shares}`;
  const up = position.pnlPct > 0;
  return `${up ? '📈' : '📉'} You're ${up ? 'up' : 'down'} ${pct}% on ${shares} (about Rs ${formatNumber(Math.abs(position.pnlRs), 0)})`;
}

// The answer first, then the reason. The score breakdown stays on the stock page.
export function stockBlock(explanation: Explanation): string {
  const symbol = explanation.symbol.split('.')[0];
  const previous = explanation.previousSignal ?? '';
  const heading = [
    `${explanation.changed ? '❗ ' : ''}${SIGNAL_ICONS[explanation.signal] ?? '⚪'} ${bold(`${symbol}: ${explanation.signalLabel}`)}`,
    explanation.changed ? `(was ${SIGNAL_LABELS[previous] ?? previous})` : '',
    explanation.price === null ? '' : `· Rs ${formatNumber(explanation.price, 2)}`,
  ];
  const lines = [heading.filter(Boolean).join(' ')];
  const position = signedPosition(explanation);
  if (position) lines.push(position);
  lines.push(field('Do', explanation.shortAction));
  if (explanation.shortWhy) lines.push(field('Why', explanation.shortWhy));
  if (explanation.sellIf) lines.push(field('Consider selling if', explanation.sellIf));
  if (explanation.closeTo) lines.push(explanation.closeTo);
  lines.push(field('Confidence', explanation.confidenceWord));
  return lines.join('\n');
}

function macroBlock(events: DigestMacroEvent[]): string | null {
  if (events.length === 0) return null;
  const lines = ['🏛️ Economy events that move sectors:'];
  for (const event of events) {
    lines.push('', `• ${event.label} (${event.date})`);
    if (event.helps.length > 0) lines.push(`  Helps: ${event.helps.join(', ')}`);
    if (event.hurts.length > 0) lines.push(`  Hurts: ${event.hurts.join(', ')}`);
    if (event.yourStocksHelped.length > 0) lines.push(`  Good for your stocks: ${event.yourStocksHelped.join(', ')}`);
    if (event.yourStocksHurt.length > 0) lines.push(`  Bad for your stocks: ${event.yourStocksHurt.join(', ')}`);
  }
  return lines.join('\n');
}

// Your stocks: all of them. Rest of the market: only the first few with a strong signal.
export function pickActivity(activity: DigestActivity[]): { shown: StockActivity[]; hiddenCount: number } {
  const groups = groupByStock(activity);
  const marketWide = groups.filter((group) => !group.isTracked && group.isHigh);
  const shown = [...groups.filter((group) => group.isTracked), ...marketWide.slice(0, MAX_MARKET_WIDE_ACTIVITY)];
  return { shown, hiddenCount: Math.max(0, marketWide.length - MAX_MARKET_WIDE_ACTIVITY) };
}

// Grouped by what it means for you, so one warning covers every stock under it.
function activityBlock(activity: DigestActivity[], date: string): string | null {
  const { shown, hiddenCount } = pickActivity(activity);
  if (shown.length === 0) return null;
  const yours = shown.filter((group) => group.isTracked);
  const risky = shown.filter((group) => !group.isTracked && group.riskLevel === 'high');
  const others = shown.filter((group) => !group.isTracked && group.riskLevel !== 'high');
  const allToday = activity.every((item) => item.tradeDate === date);
  const parts = [title('🔍', allToday ? 'Unusual activity today' : 'New unusual activity')];
  if (yours.length > 0) parts.push([section('Your stocks'), ...yours.map((group) => bullet(activityEntry(group)))].join('\n'));
  if (risky.length > 0) {
    parts.push([`🚨 ${bold('Be careful: possible pump and dump')}`, ...risky.map((group) => bullet(activityEntry(group, true)))].join('\n'));
  }
  if (others.length > 0) parts.push([`👀 ${bold('Worth a look')}`, ...others.map((group) => bullet(activityEntry(group)))].join('\n'));
  if (hiddenCount > 0) parts.push(`${hiddenCount} more on the Activity page.`);
  parts.push(italic('Not a buy signal. Check the news first.'));
  return parts.join('\n\n');
}

export function buildDigestBlocks(input: DigestInput): string[] {
  const blocks: string[] = [briefBlock(input)];

  if (input.breadth) blocks.push(`📶 ${input.breadth}`);

  if (input.healthProblems && input.healthProblems.length > 0) {
    blocks.push(['⚠️ App health: needs a look', ...input.healthProblems.map((line) => `• ${line}`), 'Details: /health or the Admin page.'].join('\n'));
  }

  if (input.brokenRules && input.brokenRules.length > 0) {
    blocks.push(['📏 Your rules: broken right now', ...input.brokenRules.map((line) => `• ${line}`)].join('\n'));
  }

  const macro = macroBlock(input.macroEvents);
  if (macro) blocks.push(macro);

  if (input.holdings.length > 0) {
    const changedCount = input.holdings.filter((item) => item.changed).length;
    const header = `📊 ${bold(`Your holdings (${input.holdings.length})`)}${changedCount > 0 ? `: ${changedCount} changed, shown first` : ''}`;
    blocks.push(`${header}\n${italic(HOLDINGS_NOTE)}`);
    for (const explanation of sortForDigest(input.holdings)) blocks.push(stockBlock(explanation));
  }

  if (input.watchlist.length > 0) {
    blocks.push(`👀 ${bold('Watchlist stocks worth a look')} (BUY signals or changes)`);
    for (const explanation of sortForDigest(input.watchlist)) blocks.push(stockBlock(explanation));
  }

  const activity = activityBlock(input.activity, input.date);
  if (activity) blocks.push(activity);

  if (input.newResults && input.newResults.length > 0) {
    blocks.push(['📈 New quarterly results for your stocks', ...input.newResults, RESULTS_NOTE].join('\n\n'));
  }

  const dealings = directorDealingsBlock(input.directorDealings);
  if (dealings) blocks.push(dealings);

  if (input.connected && input.connected.length > 0) {
    blocks.push(['🔗 Companies tied to your holdings', ...input.connected.map((text) => `• ${text}`)].join('\n'));
  }

  if (input.whaleMoves && input.whaleMoves.length > 0) {
    blocks.push(['🐋 Investors you follow', ...input.whaleMoves.map((text) => `• ${text}`), WHALES_NOTE].join('\n'));
  }

  if (input.footprints && input.footprints.length > 0) {
    blocks.push(['🐾 Whale footprints: unusual trading near investors you follow', ...input.footprints.map((text) => `• ${text}`), FOOTPRINT_NOTE].join('\n'));
  }

  if (input.maturities && input.maturities.length > 0) {
    blocks.push(['🏦 Maturing this week', ...input.maturities.map((text) => `• ${text}`)].join('\n'));
  }

  if (input.comingUp && input.comingUp.length > 0) {
    blocks.push(['📅 Coming up for your stocks', ...input.comingUp.map((item) => `• ${item.date}: ${item.text}`)].join('\n'));
  }

  blocks.push(DISCLAIMER);
  return blocks;
}

function directorDealingsBlock(dealings: DigestInput['directorDealings']): string | null {
  if (!dealings) return null;
  if (dealings.yours.length === 0 && dealings.market.length === 0) return null;
  const lines = ['👔 Director dealings'];
  if (dealings.yours.length > 0) lines.push('Your stocks:', ...dealings.yours.map((text) => `• ${text}`));
  if (dealings.market.length > 0) lines.push('Biggest director buying in the market:', ...dealings.market.map((text) => `• ${text}`));
  return lines.join('\n');
}

// Packs blocks into as few messages as possible without cutting a block in half.
export function packMessages(blocks: string[], maxChars = TELEGRAM_SAFE_CHARS): string[] {
  const messages: string[] = [];
  let current = '';
  for (const rawBlock of blocks) {
    const block = rawBlock.length > maxChars ? rawBlock.slice(0, maxChars - 3) + '...' : rawBlock;
    const candidate = current ? `${current}\n\n${block}` : block;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) messages.push(current);
    current = block;
  }
  if (current) messages.push(current);
  return messages;
}
