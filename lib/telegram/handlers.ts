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
import { loadWhaleFeed, loadWhaleHoldings, loadWhales, Whale } from '@/lib/whales/load';
import { findWhaleByQuery } from '@/lib/whales/match';
import { loadLatestResults } from '@/lib/fundamentals/results-load';
import { loadQuality } from '@/lib/quality/load';
import { QualityReport } from '@/lib/quality/scores';
import { loadGroupsCached } from '@/lib/groups/load';
import { groupExposure } from '@/lib/groups/groups';
import { DEFAULT_RISK_PCT, maxWeightFromRules, positionSize } from '@/lib/risk/sizing';
import { ratesFromPerformance } from '@/lib/performance/goal';
import { loadAiSimulation } from '@/lib/scoring/simulate-load';
import { loadSectorMoves } from '@/lib/market/sectors-load';
import { loadIdeas } from '@/lib/ideas/load';
import { loadStudies } from '@/lib/evidence/load';
import { loadWealth } from '@/lib/wealth/load';
import { loadMarketValuation } from '@/lib/market/valuation-load';
import { loadIncomePlan } from '@/lib/events/income-load';
import { loadBreadth } from '@/lib/market/breadth-load';
import { formatBreadth } from '@/lib/market/breadth';
import { loadHealth } from '@/lib/health/load';
import { formatHealth } from '@/lib/health/health';
import { formatStockValue, stockValue } from '@/lib/fundamentals/value';
import { loadConnectionInputs } from '@/lib/connections/load';
import { connectionsFor, formatConnections } from '@/lib/connections/connections';
import { parseTradeCommand } from './trades';
import { recordTrade, removeTrade } from '@/lib/performance/record';
import { resolveStock } from '@/lib/portfolio/stocks';
import { helpText, isKnownCommand, ParsedCommand } from './commands';
import {
  formatActivity,
  formatCalendar,
  formatDirectorDealings,
  formatWhale,
  formatWhales,
  formatResults,
  formatQuality,
  formatQualityList,
  formatGroups,
  formatSizing,
  formatGoal,
  formatAiTest,
  formatSectors,
  formatIdeas,
  formatEvidence,
  formatWealth,
  formatValuation,
  formatIncome,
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
const UNDO_MINUTES = 30;
const NO_OWNER =
  'I do not know whose portfolio to show. Set TELEGRAM_USER_ID in Vercel to your Supabase user id (Supabase -> Authentication -> Users).';

interface Context {
  db: SupabaseClient;
  userId: string | null;
}

async function screenerRows(db: SupabaseClient): Promise<ScreenerRow[]> {
  return loadScreenerRows();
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

// /value JKH: is this share worth more than a T-bill (your T-bill rate from the Performance page)?
async function stockValueReply(ctx: Context, query: string): Promise<string> {
  const rows = await screenerRows(ctx.db);
  const row = findStockRow(rows, query);
  if (!row) return `I could not find ${query}. Use the CSE symbol, for example /value JKH.`;
  let tbillPct: number | null = null;
  if (ctx.userId) {
    const { data: settings } = await ctx.db.from('user_settings').select('tbill_rate_pct').eq('user_id', ctx.userId).maybeSingle();
    tbillPct = settings?.tbill_rate_pct === null || settings?.tbill_rate_pct === undefined ? null : Number(settings.tbill_rate_pct);
  }
  const value = stockValue({ price: row.price, epsTtm: row.epsTtm, navPerShare: row.navPerShare, dividendYieldPct: row.dividendYieldPct, tbillPct });
  return formatStockValue(row.symbol, value);
}

// /links HAYL: how this company is tied to others (group, boards, owners, peers, prices).
async function linksReply(args: string[]): Promise<string> {
  if (args.length === 0) return 'Which stock? For example: /links HAYL';
  const inputs = await loadConnectionInputs();
  const row = findStockRow(await loadScreenerRows(), args[0]);
  if (!row) return `I could not find ${args[0]}. Use the CSE symbol, for example /links HAYL.`;
  return formatConnections(row.symbol, connectionsFor(row.id, inputs));
}

async function riskReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  return formatRisk(analysePortfolio(await loadRiskInputs(ctx.db, ctx.userId)));
}

// /groups: how much of your money sits in one business group (from the top-20 lists).
async function groupsReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const [risk, groupData] = await Promise.all([loadRiskInputs(ctx.db, ctx.userId).then(analysePortfolio), loadGroupsCached()]);
  const positions = risk.positions.map((position) => ({ stockId: position.stockId, symbol: position.symbol, valueRs: position.value }));
  return formatGroups(groupExposure(positions, groupData.groups), risk.positions.length);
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
  const performance = await loadPerformance(ctx.db, ctx.userId);
  return formatPerformance(performance.result, performance.real);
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

// /whales (query null) and /whale NAME: investors on the owner's Whales list, from the top-20 shareholder lists.
async function whalesReply(ctx: Context, query: string | null): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  if (query !== null && !query.trim()) return 'Usage: /whale NAME, for example /whale Perera';
  const allWhales = await loadWhales(ctx.db, ctx.userId);
  const picked = query === null ? allWhales : [findWhaleByQuery(query, allWhales)].filter((whale): whale is Whale => whale !== null);
  const [withHoldings, feed] = await Promise.all([loadWhaleHoldings(ctx.db, picked), loadWhaleFeed(ctx.db, picked)]);
  if (query === null) return formatWhales(withHoldings, feed);
  return formatWhale(withHoldings[0] ?? null, feed, query.trim());
}

// /quality SYMBOL: one stock in detail; /quality: every stock you hold, one line each.
async function qualityReply(ctx: Context, args: string[]): Promise<string> {
  const rows = await screenerRows(ctx.db);
  if (args.length > 0) {
    const row = findStockRow(rows, args[0]);
    if (!row) return `I could not find ${args[0]}. Use the CSE symbol, for example /quality JKH.`;
    const report = (await loadQuality(ctx.db, [row.id])).get(row.id);
    return report ? formatQuality(row.symbol, report) : `No figures on file for ${row.symbol} yet.`;
  }
  if (!ctx.userId) return NO_OWNER;
  const heldIds = Array.from((await heldStockIds(ctx)).keys());
  const quality = await loadQuality(ctx.db, heldIds);
  const items: { symbol: string; report: QualityReport }[] = [];
  for (const stockId of heldIds) {
    const report = quality.get(stockId);
    const symbol = rows.find((row) => row.id === stockId)?.symbol;
    if (report && symbol) items.push({ symbol, report });
  }
  return formatQualityList(items);
}

async function resultsReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const results = await loadLatestResults(ctx.db, Array.from(await trackedStockIds(ctx)));
  return formatResults(results.map((row) => row.figures));
}

async function goalReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const performance = await loadPerformance(ctx.db, ctx.userId);
  const sharesRs = performance.result?.currentValue ?? analysePortfolio(await loadRiskInputs(ctx.db, ctx.userId)).totalValue;
  const startRs = sharesRs + (await loadWealth(ctx.db, ctx.userId, sharesRs)).otherValue;
  const rates = ratesFromPerformance(performance.result, performance.tbillRatePct, performance.goal?.expectedPct ?? null);
  return formatGoal(performance.goal, startRs, rates);
}

// /buy, /sell, /dividend: the same recording as the Performance page (holding, return and journal stay right).
async function tradeReply(ctx: Context, kind: 'buy' | 'sell' | 'dividend', rawArgs: string[]): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const parsed = parseTradeCommand(kind, rawArgs);
  if (!parsed.ok) return parsed.message;
  const stock = await resolveStock(parsed.trade.symbol);
  if (!stock) return `I could not find ${parsed.trade.symbol}.`;
  const result = await recordTrade(ctx.db, {
    userId: ctx.userId,
    stockId: stock.id,
    symbol: stock.symbol,
    kind,
    tradeDate: todaySLT(),
    quantity: parsed.trade.quantity,
    price: parsed.trade.price,
    fees: parsed.trade.fees,
    amount: parsed.trade.amount,
    notes: parsed.trade.reason,
    stopPrice: parsed.trade.stopPrice,
    targetPrice: parsed.trade.targetPrice,
    source: 'telegram',
  });
  if (!result.ok) return result.message;
  const extras = [
    parsed.trade.fees ? `Fees taken as about Rs ${parsed.trade.fees.toLocaleString('en-LK')} (the usual rate); fix it on the Performance page if your contract note differs.` : null,
    parsed.trade.stopPrice ? `Stop Rs ${parsed.trade.stopPrice}: you get a live alert if it is reached.` : null,
    parsed.trade.targetPrice ? `Target Rs ${parsed.trade.targetPrice}: you get a live alert if it is reached.` : null,
    parsed.trade.reason ? `Reason saved to your journal: "${parsed.trade.reason}"` : kind === 'dividend' ? null : 'Tip: add your reason after the price, it goes into your decision journal.',
    'Wrong? Send /undo within 30 minutes.',
  ].filter(Boolean);
  return [result.message, ...extras].join('\n');
}

async function undoReply(ctx: Context): Promise<string> {
  if (!ctx.userId) return NO_OWNER;
  const since = new Date(Date.now() - UNDO_MINUTES * 60_000).toISOString();
  const { data: last } = await ctx.db
    .from('transactions')
    .select('id, kind, quantity, stocks(symbol)')
    .eq('user_id', ctx.userId)
    .eq('source', 'telegram')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!last) return `No trade recorded from Telegram in the last ${UNDO_MINUTES} minutes. Older trades: delete them on the Performance page.`;
  const result = await removeTrade(ctx.db, ctx.userId, last.id);
  const stock: any = Array.isArray(last.stocks) ? last.stocks[0] : last.stocks;
  return result.ok ? `Removed your ${last.kind} of ${stock?.symbol ?? '?'}; the holding is back as it was.` : result.message;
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
    case 'buy':
    case 'sell':
    case 'dividend':
      return tradeReply(ctx, command.name, command.rawArgs);
    case 'undo':
      return undoReply(ctx);
    case 'calendar':
      return calendarReply(ctx);
    case 'income':
      if (!ctx.userId) return NO_OWNER;
      return formatIncome(await loadIncomePlan(ctx.db, ctx.userId));
    case 'value':
      if (command.args.length > 0) return stockValueReply(ctx, command.args[0]);
      return formatValuation(await loadMarketValuation(ctx.db, ctx.userId ?? undefined));
    case 'wealth':
      if (!ctx.userId) return NO_OWNER;
      return formatWealth(await loadWealth(ctx.db, ctx.userId));
    case 'ideas':
      return formatIdeas(await loadIdeas(ctx.db, ctx.userId ?? undefined));
    case 'evidence':
      return formatEvidence(await loadStudies(ctx.db));
    case 'sectors': {
      const { moves, asOf, tradingDays } = await loadSectorMoves(ctx.db, ctx.userId ?? undefined);
      return formatSectors(moves, asOf, tradingDays);
    }
    case 'breadth':
      return formatBreadth(await loadBreadth());
    case 'health':
      return formatHealth(await loadHealth(ctx.db));
    case 'aitest':
      return formatAiTest(await loadAiSimulation());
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
    case 'quality':
      return qualityReply(ctx, command.args);
    case 'groups':
      return groupsReply(ctx);
    case 'links':
      return linksReply(command.args);
    case 'directors':
      return directorsReply(ctx);
    case 'whales':
      return whalesReply(ctx, null);
    case 'whale':
      return whalesReply(ctx, command.rawArgs.join(' '));
    case 'activity':
      return activityReply(ctx);
    case 'ask':
      return 'Send your question as a normal message, for example: why did my portfolio fall today?';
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
