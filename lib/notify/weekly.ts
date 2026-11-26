// Saturday weekly report for Telegram: the week in your portfolio, what to review, and what is coming. Pure.
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { HORIZONS, JournalEntry } from '@/lib/performance/journal';

export interface WeeklyMover {
  symbol: string;
  weekPct: number;
}

export interface WeeklyInput {
  weekEnd: string;
  valueNow: number | null;
  valueWeekAgo: number | null;
  aspiWeekPct: number | null;
  movers: WeeklyMover[]; // your holdings' change this week
  brokenRules: string[];
  comingUp: { date: string; text: string }[];
  journalDue: string[];
  directorDealings: string[];
  goalLine: string | null;
  ideas?: string[]; // top ideas this week (lib/ideas)
  wealthLine?: string | null; // net worth and the shares / safer split (lib/wealth)
  marketValueLines?: string[]; // is the market cheap? (lib/market/valuation)
  whaleLines?: string[]; // moves this week by investors you follow (lib/whales)
}

const MOVERS_SHOWN = 3;
const CLOSE_CALL_POINTS = 0.25;

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '+';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

// The latest value on or before the date in a sorted [date, value] series.
export function valueOnOrBefore(series: [string, number][], date: string): number | null {
  let value: number | null = null;
  for (const [pointDate, pointValue] of series) {
    if (pointDate > date) break;
    value = pointValue;
  }
  return value;
}

export function changePct(from: number | null, to: number | null): number | null {
  if (from === null || to === null || from <= 0) return null;
  return (to / from - 1) * 100;
}

// Your holdings' value now and a week ago (same share counts), and each one's change.
export function weekFromCloses(
  holdings: { stockId: number; symbol: string; quantity: number }[],
  closes: Map<number, [string, number][]>,
  weekAgoDate: string,
): { valueNow: number | null; valueWeekAgo: number | null; movers: WeeklyMover[] } {
  let valueNow = 0;
  let valueWeekAgo = 0;
  const movers: WeeklyMover[] = [];
  for (const holding of holdings) {
    const series = closes.get(holding.stockId) ?? [];
    const now = series.at(-1)?.[1] ?? null;
    const before = valueOnOrBefore(series, weekAgoDate);
    if (now === null || before === null) continue;
    valueNow += now * holding.quantity;
    valueWeekAgo += before * holding.quantity;
    const pct = changePct(before, now);
    if (pct !== null) movers.push({ symbol: holding.symbol, weekPct: pct });
  }
  if (valueWeekAgo === 0) return { valueNow: null, valueWeekAgo: null, movers: [] };
  return { valueNow, valueWeekAgo, movers: movers.sort((a, b) => b.weekPct - a.weekPct) };
}

// Journal trades that reached their 1, 3 or 6-month mark during the week: time to look back at your reason.
export function journalDueThisWeek(entries: JournalEntry[], weekStart: string, weekEnd: string): string[] {
  const due: string[] = [];
  for (const entry of entries) {
    HORIZONS.forEach((horizon, index) => {
      const markDate = new Date(Date.parse(entry.trade.tradeDate) + horizon.days * 86_400_000).toISOString().slice(0, 10);
      if (markDate < weekStart || markDate > weekEnd) return;
      const result = entry.horizons[index];
      if (!result || result.stockPct === null) return;
      const aspi = result.aspiPct !== null ? ` (ASPI ${formatPercent(result.aspiPct)})` : '';
      const reason = entry.trade.notes ? ` Your reason: "${entry.trade.notes}".` : '';
      due.push(
        `${shortSymbol(entry.trade.symbol)} ${entry.trade.kind} on ${entry.trade.tradeDate}, ${horizon.label} later: ${formatPercent(result.stockPct)}${aspi}.${reason} ${entry.verdict}`,
      );
    });
  }
  return due;
}

function portfolioLine(input: WeeklyInput): string {
  if (input.valueNow === null || input.valueWeekAgo === null) return 'No price history for your holdings this week.';
  const pct = changePct(input.valueWeekAgo, input.valueNow) ?? 0;
  const money = `${formatPercent(pct)} (${rupees(input.valueNow - input.valueWeekAgo)})`;
  if (input.aspiWeekPct === null) return `Your holdings: ${money}.`;
  const gap = pct - input.aspiWeekPct;
  let versus = 'about level with the market';
  if (gap >= CLOSE_CALL_POINTS) versus = `ahead of the market by ${formatNumber(gap, 1)} points`;
  if (gap <= -CLOSE_CALL_POINTS) versus = `behind the market by ${formatNumber(-gap, 1)} points`;
  return `Your holdings: ${money}. ASPI ${formatPercent(input.aspiWeekPct)}: you are ${versus}.`;
}

function listBlock(title: string, items: string[]): string | null {
  if (items.length === 0) return null;
  return [title, ...items.map((item) => `• ${item}`)].join('\n');
}

export function buildWeeklyBlocks(input: WeeklyInput): string[] {
  const blocks: string[] = [`🗓 Your week to ${input.weekEnd}`, portfolioLine(input)];
  // movers are sorted best first; gains and losses are listed apart so no stock shows twice.
  const moverText = (mover: WeeklyMover) => `${shortSymbol(mover.symbol)} ${formatPercent(mover.weekPct)}`;
  const best = input.movers.filter((mover) => mover.weekPct > 0).slice(0, MOVERS_SHOWN).map(moverText);
  const worst = input.movers.filter((mover) => mover.weekPct < 0).reverse().slice(0, MOVERS_SHOWN).map(moverText);
  const moverLines: string[] = [];
  if (best.length > 0) moverLines.push(`Best: ${best.join(', ')}`);
  if (worst.length > 0) moverLines.push(`Worst: ${worst.join(', ')}`);
  if (moverLines.length > 0) blocks.push(moverLines.join('\n'));
  const optional = [
    listBlock('⚠️ Rules broken now', input.brokenRules),
    listBlock('📓 Time to review these trades', input.journalDue),
    listBlock('👔 Director dealings in your stocks this week', input.directorDealings),
    listBlock('🐋 Investors you follow (public filings)', input.whaleLines ?? []),
    listBlock('📅 Next two weeks', input.comingUp.map((item) => `${item.date}: ${item.text}`)),
    listBlock('📏 Is the market cheap?', input.marketValueLines ?? []),
    listBlock('💡 Ideas worth researching (Ideas page for details)', input.ideas ?? []),
  ];
  for (const block of optional) {
    if (block) blocks.push(block);
  }
  if (input.wealthLine) blocks.push(`🏦 ${input.wealthLine}`);
  if (input.goalLine) blocks.push(`🎯 ${input.goalLine}`);
  blocks.push('Have a good weekend. Not financial advice.');
  return blocks;
}
