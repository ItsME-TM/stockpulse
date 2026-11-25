// Answers one bot command from our own tables (service client, no LLM calls).
// The service client skips RLS, so every per-user query is filtered by the owner's user id.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { formatNumber, getLatestAnalyses } from '@/lib/db/queries';
import { filterRows, findStockRow, parseFilters, ScreenerRow, sortRows } from '@/lib/fundamentals/screener';
import { explainKeyNumbers, sectorAverages } from '@/lib/fundamentals/explain';
import { loadCandidateExtras, loadRiskInputs, loadScreenerRows } from '@/lib/risk/load';
import { loadRuleChecks } from '@/lib/rules/load';
import { checkPreTrade } from '@/lib/risk/pretrade';
import { loadCalendar } from '@/lib/events/load';
import { analysePortfolio } from '@/lib/risk/portfolio';
import { runScenario, SCENARIOS } from '@/lib/risk/scenarios';
import { loadPerformance } from '@/lib/performance/load';
import { loadCommodityTrends } from '@/lib/commodities/load';
import { loadActivity } from '@/lib/notify/activity';
import { packMessages } from '@/lib/notify/digest';
import { resolveOwner } from '@/lib/db/owner';
import { loadDealings } from '@/lib/directors/load';
import { loadLatestResults } from '@/lib/fundamentals/results-load';
import { DEFAULT_RISK_PCT, maxWeightFromRules, positionSize } from '@/lib/risk/sizing';
import { ratesFromPerformance } from '@/lib/performance/goal';
import { loadAiSimulation } from '@/lib/scoring/simulate-load';
import { loadSectorMoves } from '@/lib/market/sectors-load';
import { helpText, isKnownCommand, ParsedCommand } from './commands';
import {
  formatActivity,
  formatCalendar,
  formatDirectorDealings,
  formatResults,
  formatSizing,
  formatGoal,
  formatAiTest,
  formatSectors,
  formatPreTrade,
  formatRules,
  formatMarket,
  formatPerformance,
  formatPortfolio,
  formatRisk,
  formatScreenerList,
  formatStock,
  formatStressDetail,
  formatStressList,
  formatWorld,
  PortfolioLine,
} from './format';

const ACTIVITY_DAYS = 3;
const DEALINGS_DAYS = 30;
const NO_OWNER =
  'I do not know whose portfolio to show. Set TELEGRAM_USER_ID in Vercel to your Supabase user id (Supabase -> Authentication -> Users).';

interface Context {
  db: SupabaseClient;
  userId: string | null;
}

async function screenerRows(db: SupabaseClient): Promise<ScreenerRow[]> {
  return loadScreenerRows(db);
}

async function heldStockIds(ctx: Context): Promise<Map<number, { quantity: number; avgCost: number }>> {
  const held = new Map<number, { quantity: number; avgCost: number }>();
  if (!ctx.userId) return held;
  const { data } = await ctx.db.from('holdings').select('stock_id, quantity, avg_cost').eq('user_id', ctx.userId);
  for (const row of data ?? []) held.set(row.stock_id, { quantity: Number(row.quantity), avgCost: Number(row.avg_cost) });
  return held;
}

async function portfolioReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const held = await heldStockIds(ctx);
  const ids = Array.from(held.keys());
  const [rows, { latest }] = await Promise.all([screenerRows(ctx.db), getLatestAnalyses(ctx.db, ids)]);
  const lines: PortfolioLine[] = [];
  for (const row of rows) {
    const holding = held.get(row.id);
    if (!holding) continue;
    lines.push({ symbol: row.symbol, quantity: holding.quantity, avgCost: holding.avgCost, price: row.price, changePct: row.changePct, signal: latest.get(row.id)?.signal ?? null });
  }
  lines.sort((a, b) => (b.price ?? b.avgCost) * b.quantity - (a.price ?? a.avgCost) * a.quantity);
  return formatPortfolio(lines);
}

async function stockReply(ctx: Context, args: string[]): Promise<string> {
  if (args.length === 0) return 'Which stock? For example: /stock JKH';
  const rows = await screenerRows(ctx.db);
  const row = findStockRow(rows, args[0]);
  if (!row) return `I could not find ${args[0]}. Use the CSE symbol, for example /stock JKH or /stock COMB.`;

  const held = await heldStockIds(ctx);
  const { data: analysis } = await ctx.db
    .from('stock_analysis')
    .select('signal, confidence, analysis_date, action_for_holder, action_for_new_buyer')
    .eq('stock_id', row.id)
    .order('analysis_date', { ascending: false })
    .limit(1)
    .maybeSingle();
  const action = held.has(row.id) ? analysis?.action_for_holder : analysis?.action_for_new_buyer;
  const summary = analysis
    ? { signal: analysis.signal, confidence: analysis.confidence === null ? null : Number(analysis.confidence), analysisDate: analysis.analysis_date, action: action ?? null }
    : null;
  return formatStock(row, explainKeyNumbers(row, sectorAverages(rows, row.sector)), summary);
}

async function riskReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  return formatRisk(analysePortfolio(await loadRiskInputs(ctx.db, ctx.userId)));
}

async function stressReply(ctx: Context, args: string[]): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const risk = analysePortfolio(await loadRiskInputs(ctx.db, ctx.userId));
  if (risk.positions.length === 0) return 'No holdings yet, so there is nothing to stress-test.';
  const wanted = (args[0] ?? '').toLowerCase();
  const scenario = SCENARIOS.find((candidate) => candidate.key === wanted);
  if (scenario) return formatStressDetail(runScenario(scenario, risk.positions));
  const intro = wanted ? `I do not know the scenario "${wanted}". ` : '';
  return intro + formatStressList(SCENARIOS.map((candidate) => runScenario(candidate, risk.positions)));
}

async function performanceReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  return formatPerformance((await loadPerformance(ctx.db, ctx.userId)).result);
}

async function marketReply(ctx: Context): Promise<string> {
  const [{ data: brief }, { data: aspi }] = await Promise.all([
    ctx.db.from('market_brief').select('brief_date, headline, summary, mood').order('brief_date', { ascending: false }).limit(1).maybeSingle(),
    ctx.db.from('index_daily').select('trade_date, value, change_pct').eq('index_code', 'ASPI').order('trade_date', { ascending: false }).limit(1).maybeSingle(),
  ]);
  return formatMarket({
    headline: brief?.headline ?? null,
    summary: brief?.summary ?? null,
    mood: brief?.mood ?? null,
    briefDate: brief?.brief_date ?? null,
    aspi: aspi ? Number(aspi.value) : null,
    aspiChangePct: aspi?.change_pct === null || aspi?.change_pct === undefined ? null : Number(aspi.change_pct),
    aspiDate: aspi?.trade_date ?? null,
  });
}

async function worldReply(ctx: Context): Promise<string> {
  return formatWorld(await loadCommodityTrends(ctx.db));
}

async function cheapReply(ctx: Context): Promise<string> {
  const rows = await screenerRows(ctx.db);
  const filters = parseFilters({ profitable: '1', maxPe: '10', sort: 'pe', dir: 'asc' });
  const cheap = sortRows(filterRows(rows, filters), filters.sort, filters.dir);
  return formatScreenerList('Profitable stocks with P/E 10 or less', cheap, (row) => `P/E ${formatNumber(row.pe, 1)} · P/BV ${formatNumber(row.pbv, 2)} · ${row.sector ?? '-'}`);
}

async function dividendsReply(ctx: Context): Promise<string> {
  const rows = await screenerRows(ctx.db);
  const filters = parseFilters({ minDy: '5', sort: 'dividendYieldPct', dir: 'desc' });
  const payers = sortRows(filterRows(rows, filters), filters.sort, filters.dir);
  return formatScreenerList('Dividend yield 5% or more', payers, (row) => `yield ${formatNumber(row.dividendYieldPct, 1)}% · P/E ${formatNumber(row.pe, 1)} · ${row.sector ?? '-'}`);
}

async function activityReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const [held, { data: watched }] = await Promise.all([heldStockIds(ctx), ctx.db.from('watchlist').select('stock_id').eq('user_id', ctx.userId)]);
  const trackedIds = new Set<number>([...held.keys(), ...(watched ?? []).map((row) => row.stock_id as number)]);
  const items = await loadActivity(addDays(todaySLT(), -ACTIVITY_DAYS), trackedIds);
  return formatActivity(items.filter((item) => item.isTracked));
}

async function rulesReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  return formatRules((await loadRuleChecks(ctx.db, ctx.userId)).checks);
}

async function calendarReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  return formatCalendar(await loadCalendar(ctx.db, ctx.userId));
}

async function trackedStockIds(ctx: Context): Promise<Set<number>> {
  const trackedIds = new Set<number>();
  if (!ctx.userId) return trackedIds;
  for (const stockId of (await heldStockIds(ctx)).keys()) trackedIds.add(stockId);
  const { data: watched } = await ctx.db.from('watchlist').select('stock_id').eq('user_id', ctx.userId);
  for (const row of watched ?? []) trackedIds.add(row.stock_id);
  return trackedIds;
}

async function directorsReply(ctx: Context): Promise<string> {
  const dealings = await loadDealings(ctx.db, { since: addDays(todaySLT(), -DEALINGS_DAYS) });
  return formatDirectorDealings(dealings, await trackedStockIds(ctx), DEALINGS_DAYS);
}

async function resultsReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const results = await loadLatestResults(ctx.db, Array.from(await trackedStockIds(ctx)));
  return formatResults(results.map((row) => row.figures));
}

async function goalReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const performance = await loadPerformance(ctx.db, ctx.userId);
  const startRs = performance.result?.currentValue ?? analysePortfolio(await loadRiskInputs(ctx.db, ctx.userId)).totalValue;
  const rates = ratesFromPerformance(performance.result, performance.tbillRatePct, performance.goal?.expectedPct ?? null);
  return formatGoal(performance.goal, startRs, rates);
}

// /size JKH 16 [1.5]: shares to buy at the last price so a fall to the stop loses at most RISK% of the portfolio.
async function sizeReply(ctx: Context, args: string[]): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  if (args.length < 2) return 'Usage: /size SYMBOL STOP [RISK%], for example /size JKH 16';
  const { checks, risk, rows } = await loadRuleChecks(ctx.db, ctx.userId);
  const stock = findStockRow(rows, args[0]);
  if (!stock) return `I could not find ${args[0]}.`;
  if (!stock.price) return `No price known for ${stock.symbol}.`;
  const stopPrice = Number(args[1].replace(/,/g, ''));
  const riskPct = args[2] ? Number(args[2].replace('%', '')) : DEFAULT_RISK_PCT;
  const existingValue = risk.positions.find((position) => position.stockId === stock.id)?.value ?? 0;
  const result = positionSize({
    portfolioValue: risk.totalValue,
    existingValue,
    entryPrice: stock.price,
    stopPrice,
    riskPct,
    maxWeightPct: maxWeightFromRules(checks.map((check) => check.rule)),
  });
  return formatSizing(stock.symbol, stock.price, stopPrice, riskPct, result);
}

// /check JKH 1000 [18.50]
async function checkReply(ctx: Context, args: string[]): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  if (args.length < 2) return 'Usage: /check SYMBOL SHARES [PRICE], for example /check JKH 1000';
  const { checks, risk, rows } = await loadRuleChecks(ctx.db, ctx.userId);
  const stock = findStockRow(rows, args[0]);
  if (!stock) return `I could not find ${args[0]}.`;
  const shares = Number(args[1].replace(/,/g, ''));
  const price = args[2] ? Number(args[2].replace(/,/g, '')) : stock.price;
  if (!(shares > 0)) return 'The number of shares must be a positive number.';
  if (!price || !(price > 0)) return `No price known for ${stock.symbol}: add the price, e.g. /check ${args[0]} ${args[1]} 18.50`;

  const extras = await loadCandidateExtras(ctx.db, stock.id);
  const prices = new Map<number, number>();
  for (const row of rows) {
    if (row.price !== null) prices.set(row.id, row.price);
  }
  const rules = checks.map((check) => check.rule);
  const result = checkPreTrade({ stock, shares, price, avgDailyVolume: extras.avgDailyVolume, holdings: risk.positions, rules, prices });
  return formatPreTrade(stock, shares, price, result, extras.signal);
}

async function replyText(command: ParsedCommand, ctx: Context): Promise<string> {
  switch (command.name) {
    case 'help':
      return helpText();
    case 'portfolio':
      return portfolioReply(ctx);
    case 'stock':
      return stockReply(ctx, command.args);
    case 'risk':
      return riskReply(ctx);
    case 'stress':
      return stressReply(ctx, command.args);
    case 'performance':
      return performanceReply(ctx);
    case 'goal':
      return goalReply(ctx);
    case 'rules':
      return rulesReply(ctx);
    case 'check':
      return checkReply(ctx, command.args);
    case 'size':
      return sizeReply(ctx, command.args);
    case 'calendar':
      return calendarReply(ctx);
    case 'sectors': {
      const { moves, asOf } = await loadSectorMoves(ctx.db, ctx.userId ?? undefined);
      return formatSectors(moves, asOf);
    }
    case 'aitest':
      return formatAiTest(await loadAiSimulation(ctx.db));
    case 'market':
      return marketReply(ctx);
    case 'world':
      return worldReply(ctx);
    case 'cheap':
      return cheapReply(ctx);
    case 'dividends':
      return dividendsReply(ctx);
    case 'results':
      return resultsReply(ctx);
    case 'directors':
      return directorsReply(ctx);
    case 'activity':
      return activityReply(ctx);
    default:
      return `I do not know /${command.name}.\n\n${helpText()}`;
  }
}

// Messages to send back, split so none goes over Telegram's size limit.
export async function answerCommand(command: ParsedCommand, db: SupabaseClient): Promise<string[]> {
  const needsOwner = isKnownCommand(command.name) && command.name !== 'help';
  const userId = needsOwner ? await resolveOwner(db) : null;
  const text = await replyText(command, { db, userId });
  return packMessages(text.split('\n\n'));
}
