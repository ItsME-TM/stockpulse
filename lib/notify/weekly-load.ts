// Gathers everything the Saturday weekly report needs for one user.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays } from '@/lib/dates';
import { loadRuleChecks } from '@/lib/rules/load';
import { brokenRules } from '@/lib/rules/rules';
import { loadCalendar } from '@/lib/events/load';
import { loadAspi, loadCloses, loadPerformance } from '@/lib/performance/load';
import { goalSummaryLine, ratesFromPerformance } from '@/lib/performance/goal';
import { loadDealings } from '@/lib/directors/load';
import { dealingSentence } from '@/lib/directors/dealings';
import { changePct, journalDueThisWeek, valueOnOrBefore, weekFromCloses, WeeklyInput } from './weekly';
import { loadIdeas } from '@/lib/ideas/load';
import { ideaLine } from '@/lib/ideas/ideas';
import { loadWealth } from '@/lib/wealth/load';
import { allocationSentence, WealthSummary } from '@/lib/wealth/wealth';
import { loadMarketValuation } from '@/lib/market/valuation-load';
import { loadWhaleFeed, loadWhales } from '@/lib/whales/load';

const WEEK_DAYS = 7;
const HISTORY_DAYS = 14; // enough closes to find last week's close over a holiday
const COMING_UP_DAYS = 14;
const WEEKLY_IDEAS = 5;
const WEEKLY_WHALE_LINES = 8;

// Everything the Saturday report needs, for the owner (service client, so every query is filtered by userId).
export async function loadWeeklyInput(db: SupabaseClient, userId: string, today: string): Promise<WeeklyInput> {
  const weekAgo = addDays(today, -WEEK_DAYS);
  const weekStart = addDays(weekAgo, 1);
  const { data: holdingRows } = await db.from('holdings').select('stock_id, quantity, stocks(symbol)').eq('user_id', userId);
  const holdings = (holdingRows ?? []).map((row: any) => ({
    stockId: row.stock_id as number,
    symbol: (Array.isArray(row.stocks) ? row.stocks[0] : row.stocks)?.symbol ?? '?',
    quantity: Number(row.quantity),
  }));
  const { data: watched } = await db.from('watchlist').select('stock_id').eq('user_id', userId);
  const trackedIds = Array.from(new Set([...holdings.map((holding) => holding.stockId), ...(watched ?? []).map((row) => row.stock_id as number)]));

  const historyStart = addDays(today, -HISTORY_DAYS);
  const [closes, aspi, rules, calendar, performance, dealings, ideas, wealth, valuation, whaleLines] = await Promise.all([
    loadCloses(db, holdings.map((holding) => holding.stockId), historyStart),
    loadAspi(db, historyStart),
    loadRuleChecks(db, userId),
    loadCalendar(db, userId),
    loadPerformance(db, userId),
    loadDealings(db, { since: weekStart, stockIds: trackedIds }),
    loadIdeas(db, userId).catch(() => []),
    loadWealth(db, userId).catch(() => null),
    loadMarketValuation(db, userId).catch(() => null),
    loadWeeklyWhaleLines(db, userId, weekStart).catch(() => []),
  ]);

  const week = weekFromCloses(holdings, closes, weekAgo);
  const aspiWeekPct = changePct(valueOnOrBefore(aspi, weekAgo), aspi.at(-1)?.[1] ?? null);
  const lastComingDay = addDays(today, COMING_UP_DAYS);

  let goalLine: string | null = null;
  if (performance.goal) {
    const rates = ratesFromPerformance(performance.result, performance.tbillRatePct, performance.goal.expectedPct);
    const sharesRs = performance.result?.currentValue ?? week.valueNow ?? 0;
    const startRs = sharesRs + (wealth?.otherValue ?? 0); // the goal counts everything you own
    goalLine = goalSummaryLine(performance.goal, startRs, rates);
  }

  return {
    weekEnd: today,
    valueNow: week.valueNow,
    valueWeekAgo: week.valueWeekAgo,
    aspiWeekPct,
    movers: week.movers,
    brokenRules: brokenRules(rules.checks).flatMap((check) => check.breaches.map((breach) => breach.message)),
    comingUp: calendar.upcoming.filter((item) => item.date <= lastComingDay),
    journalDue: journalDueThisWeek(performance.journal, weekStart, today),
    directorDealings: dealings.map(dealingSentence),
    goalLine,
    ideas: ideas.slice(0, WEEKLY_IDEAS).map(ideaLine),
    wealthLine: wealth ? wealthLine(wealth) : null,
    marketValueLines: valuation && valuation.pe !== null ? valuation.sentences : [],
    whaleLines,
  };
}

// Feed items (top-20 changes, dealings, 5% announcements) of the owner's followed investors dated this week.
async function loadWeeklyWhaleLines(db: SupabaseClient, userId: string, weekStart: string): Promise<string[]> {
  const whales = await loadWhales(db, userId);
  if (whales.length === 0) return [];
  const feed = await loadWhaleFeed(db, whales);
  return feed
    .filter((item) => item.date >= weekStart)
    .slice(0, WEEKLY_WHALE_LINES)
    .map((item) => `${item.whaleName}: ${item.text}`);
}

function wealthLine(wealth: WealthSummary): string | null {
  if (wealth.assets.length === 0) return null;
  const split = allocationSentence(wealth) ?? `${Math.round(wealth.equityPct)}% in shares.`;
  return `Net worth Rs ${Math.round(wealth.netWorth).toLocaleString('en-LK')}: ${split}`;
}
