// Builds the Telegram morning brief / evening digest as plain-language text blocks, then packs them into
// messages under Telegram's size limit. No database access here, so it is easy to test.
import { WHALES_NOTE } from '@/lib/whales/alerts';
import { FOOTPRINT_NOTE } from '@/lib/whales/footprints';
import { Explanation, scoreSentence } from './explain';
import { NORMAL_THRESHOLD } from '@/lib/scoring/scores';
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
  symbol: string;
  name: string;
  label: string;
  reason: string;
  severity: string;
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
const COMPACT_REASON_COUNT = 2;

const HOW_TO_READ =
  `How to read this:\n` +
  `• Score runs from -100 (very negative) to +100 (very positive).\n` +
  `• BUY at about +${NORMAL_THRESHOLD} or more, SELL at about -${NORMAL_THRESHOLD} or less, HOLD in between (the app tunes these levels from past results).\n` +
  `• Confidence = how sure the app is. Under 40% = weak hint, 40-60% = medium, over 60% = fairly sure.`;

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

// Unchanged HOLDs get a shorter block so the digest stays readable; everything else gets the full reasoning.
export function stockBlock(explanation: Explanation): string {
  const compact = !explanation.changed && explanation.signal === 'HOLD';
  const changeText = explanation.changed ? ` (changed from ${explanation.previousSignal})` : '';
  const lines = [
    `${explanation.changed ? '❗ ' : ''}${SIGNAL_ICONS[explanation.signal] ?? '⚪'} ${explanation.symbol} (${explanation.name}): ${explanation.signalLabel}${changeText}`,
  ];
  if (explanation.priceLine) lines.push(explanation.priceLine);
  lines.push(scoreSentence(explanation));
  lines.push(explanation.zoneLine);
  lines.push(explanation.confidenceLine);

  const reasons = compact ? explanation.reasons.slice(0, COMPACT_REASON_COUNT) : explanation.reasons;
  if (reasons.length > 0) {
    lines.push('Why:');
    for (const reason of reasons) lines.push(`• ${reason}`);
  }
  lines.push(`👉 What to do: ${explanation.action}`);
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

function activityLine(item: DigestActivity): string {
  const lines = [`• ${item.symbol} (${item.name}): ${item.label}`, `  ${item.reason}`];
  if (item.riskLevel === 'high') lines.push(`  ⚠️ High pump-and-dump risk: ${item.riskReasons.join(', ')}. Be careful buying on rumours.`);
  else if (item.riskLevel === 'medium') lines.push(`  ⚠️ Some risk: ${item.riskReasons.join(', ')}.`);
  return lines.join('\n');
}

// Tracked stocks: every flag. Rest of the market: only a few high-severity ones.
export function pickActivity(activity: DigestActivity[]): DigestActivity[] {
  const tracked = activity.filter((item) => item.isTracked);
  const marketWide = activity.filter((item) => !item.isTracked && item.severity === 'high').slice(0, MAX_MARKET_WIDE_ACTIVITY);
  return [...tracked, ...marketWide];
}

function activityBlock(activity: DigestActivity[]): string | null {
  const picked = pickActivity(activity);
  if (picked.length === 0) return null;
  const tracked = picked.filter((item) => item.isTracked);
  const others = picked.filter((item) => !item.isTracked);
  const lines = ['🔍 Unusual activity (public data only, not a buy signal):'];
  if (tracked.length > 0) lines.push('', 'Your stocks:', ...tracked.map(activityLine));
  if (others.length > 0) lines.push('', 'Rest of the market:', ...others.map(activityLine));
  return lines.join('\n');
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
    const header = `📊 Your holdings (${input.holdings.length})${changedCount > 0 ? `: ${changedCount} signal(s) changed, shown first` : ''}\n\n${HOW_TO_READ}`;
    blocks.push(header);
    for (const explanation of sortForDigest(input.holdings)) blocks.push(stockBlock(explanation));
  }

  if (input.watchlist.length > 0) {
    blocks.push('👀 Watchlist stocks worth a look (BUY signals or changes):');
    for (const explanation of sortForDigest(input.watchlist)) blocks.push(stockBlock(explanation));
  }

  const activity = activityBlock(input.activity);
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
