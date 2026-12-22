// Job: sends the morning / evening Telegram digest and the Saturday weekly report, then a short "it's ready" push to your phone.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { addDays, minutesOfDaySLT, todaySLT } from '@/lib/dates';
import { sendTelegramMessages, telegramConfigured } from '@/lib/notify/telegram';
import { AnalysisForExplain, Explanation, explainAnalysis } from '@/lib/notify/explain';
import { buildDigestBlocks, DigestMacroEvent, packMessages } from '@/lib/notify/digest';
import { loadRecentMacroEvents } from '@/lib/macro/events';
import { loadActivity, markActivitySent, onlyUnsentActivity } from '@/lib/notify/activity';
import { resolveOwner } from '@/lib/db/owner';
import { loadRuleChecks } from '@/lib/rules/load';
import { brokenRules } from '@/lib/rules/rules';
import { loadCalendar } from '@/lib/events/load';
import { eventLabel, getFactor, normalizeSector } from '@/lib/macro/factors';
import { loadDealings } from '@/lib/directors/load';
import { loadUnsentResults, markResultsSent, ResultsRow } from '@/lib/fundamentals/results-load';
import { resultsText } from '@/lib/fundamentals/results';
import { loadWeeklyInput } from '@/lib/notify/weekly-load';
import { buildWeeklyBlocks } from '@/lib/notify/weekly';
import { loadOtherAssets } from '@/lib/wealth/load';
import { maturitySentence, summariseWealth } from '@/lib/wealth/wealth';
import { dealingSentence, isMeaningful, summariseByStock, summarySentence } from '@/lib/directors/dealings';
import { loadWhales } from '@/lib/whales/load';
import { findWhaleInText } from '@/lib/whales/match';
import { whaleAlertLines } from '@/lib/whales/alerts';
import { loadUnalertedMoves, markMovesAlerted } from '@/lib/whales/store';
import { loadHealth } from '@/lib/health/load';
import { loadBreadth } from '@/lib/market/breadth-load';
import { breadthLine } from '@/lib/market/breadth';
import { loadConnectionInputs } from '@/lib/connections/load';
import { connectedEventLines, StockEvent } from '@/lib/connections/connections';
import { loadScreenerRows } from '@/lib/risk/load';
import { loadWhaleFootprints } from '@/lib/whales/footprints-load';
import { footprintLine } from '@/lib/whales/footprints';
import { pushNote, pushToOwner } from '@/lib/push/send';
import { digestPush, weeklyPush } from '@/lib/push/messages';

const ANALYSIS_LOOKBACK_DAYS = 10;
const MORNING_LOOKBACK_DAYS = 4; // Monday morning still shows Friday's scan
const EVENING_LOOKBACK_DAYS = 1;
const MIN_SECTOR_STRENGTH = 2; // only clear effects in the message, mild ones stay on the website

interface TrackedStockInfo {
  id: number;
  symbol: string;
  sector: string | null;
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

async function loadExplanations(heldIds: Set<number>, watchedIds: Set<number>, today: string) {
  const db = getServiceClient();
  const ids = Array.from(new Set([...heldIds, ...watchedIds]));
  if (ids.length === 0) return { holdings: [] as Explanation[], watchlist: [] as Explanation[] };

  const { data } = await db
    .from('stock_analysis')
    .select('stock_id, analysis_date, signal, confidence, final_score, quant_score, action_for_holder, action_for_new_buyer, model, inputs_snapshot, stocks(symbol, name)')
    .in('stock_id', ids)
    .gte('analysis_date', addDays(today, -ANALYSIS_LOOKBACK_DAYS))
    .order('analysis_date', { ascending: false });

  // Newest analysis per stock, plus the signal of the one before it.
  const latest = new Map<number, any>();
  const previousSignal = new Map<number, string>();
  for (const row of (data ?? []) as any[]) {
    if (!latest.has(row.stock_id)) latest.set(row.stock_id, row);
    else if (!previousSignal.has(row.stock_id)) previousSignal.set(row.stock_id, row.signal);
  }

  const holdings: Explanation[] = [];
  const watchlist: Explanation[] = [];
  for (const [stockId, row] of latest) {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    const isHolding = heldIds.has(stockId);
    const input: AnalysisForExplain = { ...row, symbol: stock?.symbol ?? '?', name: stock?.name ?? '', previousSignal: previousSignal.get(stockId), isHolding };
    const explanation = explainAnalysis(input);
    if (isHolding) holdings.push(explanation);
    // Watchlist: only what is worth acting on, so the digest does not double in length.
    else if (explanation.changed || explanation.signal === 'BUY' || explanation.signal === 'STRONG_BUY') watchlist.push(explanation);
  }
  return { holdings, watchlist };
}

async function loadMacroEvents(days: number, tracked: TrackedStockInfo[], heldIds: Set<number>): Promise<DigestMacroEvent[]> {
  const events = await loadRecentMacroEvents(getServiceClient(), days);
  const held = tracked.filter((stock) => heldIds.has(stock.id) && stock.sector);

  return events.map((event) => {
    const impacts = (getFactor(event.factor_key)?.impacts ?? []).filter((impact) => impact.strength >= MIN_SECTOR_STRENGTH);
    const effectFor = (sector: string) => impacts.find((impact) => normalizeSector(impact.sector) === normalizeSector(sector));
    const sign = event.direction >= 0 ? 1 : -1;

    const helps = impacts.filter((impact) => impact.effect * sign > 0).map((impact) => impact.sector);
    const hurts = impacts.filter((impact) => impact.effect * sign < 0).map((impact) => impact.sector);
    const yourStocksHelped = held.filter((stock) => (effectFor(stock.sector!)?.effect ?? 0) * sign > 0).map((stock) => shortSymbol(stock.symbol));
    const yourStocksHurt = held.filter((stock) => (effectFor(stock.sector!)?.effect ?? 0) * sign < 0).map((stock) => shortSymbol(stock.symbol));
    return { label: eventLabel(event.factor_key, event.direction), date: event.event_date, helps, hurts, yourStocksHelped, yourStocksHurt };
  });
}

const COMING_UP_DAYS = 7;
const MATURITY_REMINDER_DAYS = 7;
const MARKET_DEALINGS_SHOWN = 3;

// Every dealing in your stocks, plus the market's biggest net director buying, since the last digest. Never fails the digest.
async function loadDirectorDealings(since: string, trackedIds: Set<number>) {
  try {
    const dealings = await loadDealings(getServiceClient(), { since });
    const yours = dealings.filter((row) => trackedIds.has(row.stockId)).map(dealingSentence);
    const market = summariseByStock(dealings.filter((row) => !trackedIds.has(row.stockId)))
      .filter((summary) => summary.lean === 'buying' && isMeaningful(summary))
      .slice(0, MARKET_DEALINGS_SHOWN)
      .map(summarySentence);
    return { yours, market };
  } catch (error) {
    console.error('digest director dealings', error);
    return { yours: [], market: [] };
  }
}

// The owner's broken rules and the next week's dividends/AGMs. Never fails the digest: these are extras.
async function loadPersonalBlocks(isMorning: boolean, today: string) {
  const db = getServiceClient();
  try {
    const owner = await resolveOwner(db);
    if (!owner) return { brokenRules: [], comingUp: [], maturities: [] };
    const [rules, calendar, assets] = await Promise.all([isMorning ? null : loadRuleChecks(db, owner), loadCalendar(db, owner), loadOtherAssets(db, owner)]);
    const lastDay = addDays(today, COMING_UP_DAYS);
    const maturing = summariseWealth(0, assets, today, null).maturingSoon.filter((asset) => (asset.daysToMaturity ?? 99) <= MATURITY_REMINDER_DAYS);
    return {
      brokenRules: rules ? brokenRules(rules.checks).flatMap((check) => check.breaches.map((breach) => breach.message)) : [],
      comingUp: calendar.upcoming.filter((item) => item.date <= lastDay),
      // Morning only, so a maturity is not repeated twice a day.
      maturities: isMorning ? maturing.map(maturitySentence) : [],
    };
  } catch (error) {
    console.error('digest personal blocks', error);
    return { brokenRules: [], comingUp: [], maturities: [] };
  }
}

// Quarterly results read since the last digest. Never fails the digest (e.g. before migration 0009 is applied).
async function loadNewResults(trackedIds: Set<number>): Promise<ResultsRow[]> {
  try {
    return await loadUnsentResults(getServiceClient(), Array.from(trackedIds));
  } catch (error) {
    console.error('digest new results', error);
    return [];
  }
}

interface WhaleDigest {
  lines: string[];
  newestCreatedAt: string | null;
}

// Investors on the owner's Whales list: top-20 list changes not sent yet, and their director dealings since the
// last digest. Never fails the digest (e.g. before migration 0015 is applied).
async function loadWhaleDigest(since: string, today: string): Promise<WhaleDigest> {
  try {
    const db = getServiceClient();
    const owner = await resolveOwner(db);
    if (!owner) return { lines: [], newestCreatedAt: null };
    const whales = await loadWhales(db, owner);
    const unalerted = await loadUnalertedMoves();
    if (whales.length === 0) return { lines: [], newestCreatedAt: unalerted.newestCreatedAt };

    const dealingLines = (await loadDealings(db, { since }))
      .map((row) => ({ row, whale: findWhaleInText(row.directorNames, whales) ?? findWhaleInText(row.relatedParty, whales) }))
      .filter((entry) => entry.whale !== null)
      .map((entry) => `${entry.whale?.name}: ${dealingSentence(entry.row)}`);
    return { lines: [...whaleAlertLines(unalerted.moves, whales, today), ...dealingLines], newestCreatedAt: unalerted.newestCreatedAt };
  } catch (error) {
    console.error('digest whales', error);
    return { lines: [], newestCreatedAt: null };
  }
}

// Evening: unusual trading today in stocks the investors you follow hold, or are tied to. Never fails the digest.
async function loadFootprintLines(): Promise<string[]> {
  try {
    const db = getServiceClient();
    const owner = await resolveOwner(db);
    if (!owner) return [];
    return (await loadWhaleFootprints(db, owner)).map(footprintLine);
  } catch (error) {
    console.error('digest whale footprints', error);
    return [];
  }
}

// Evening: anything wrong with the data (failed jobs, stale prices ...). Never fails the digest.
async function loadHealthProblems(): Promise<string[]> {
  try {
    return (await loadHealth(getServiceClient())).problems;
  } catch (error) {
    console.error('digest health', error);
    return [];
  }
}

const KNOCK_ON_MOVE_PCT = 5; // a move this big at a company tied to one you hold is worth a line

// Evening: director dealings and big price moves today at companies tied (group / boards / owners) to your holdings.
// Never fails the digest.
async function loadConnectedLines(heldIds: Set<number>, since: string): Promise<string[]> {
  if (heldIds.size === 0) return [];
  try {
    const [inputs, rows, dealings] = await Promise.all([loadConnectionInputs(), loadScreenerRows(), loadDealings(getServiceClient(), { since })]);
    const events: StockEvent[] = [];
    for (const row of rows) {
      if (row.changePct === null || Math.abs(row.changePct) < KNOCK_ON_MOVE_PCT) continue;
      const direction = row.changePct > 0 ? 'up' : 'down';
      events.push({ stockId: row.id, text: `${direction} ${Math.abs(row.changePct).toFixed(1)}% today.` });
    }
    for (const dealing of dealings) {
      const sentence = dealingSentence(dealing);
      events.push({ stockId: dealing.stockId, text: sentence.slice(sentence.indexOf(': ') + 2) });
    }
    return connectedEventLines(Array.from(heldIds), events, inputs);
  } catch (error) {
    console.error('digest connected companies', error);
    return [];
  }
}

// Morning: one line on how many stocks rose vs fell yesterday. Never fails the digest (e.g. before the full price backfill).
async function loadBreadthLine(): Promise<string | null> {
  try {
    const breadth = await loadBreadth();
    return breadth ? breadthLine(breadth) : null;
  } catch (error) {
    console.error('digest breadth', error);
    return null;
  }
}

// Saturday: the week in your portfolio, trades due for review, what is coming, and your goal.
async function runWeekly(today: string) {
  const db = getServiceClient();
  const owner = await resolveOwner(db);
  if (!owner) return { processed: 0, note: 'no owner (set TELEGRAM_USER_ID); weekly report not sent' };
  const messages = packMessages(buildWeeklyBlocks(await loadWeeklyInput(db, owner, today)));
  if (!telegramConfigured()) return { processed: 0, note: 'Telegram not configured; weekly report not sent' };
  await sendTelegramMessages(messages);
  const push = await pushToOwner(owner, 'digests', weeklyPush());
  return { processed: messages.length, note: `weekly report: ${messages.length} message(s)${pushNote(push)}` };
}

// GitHub can start the morning run hours late; after noon the evening digest is the useful one.
const MORNING_DIGEST_CUTOFF_MINUTES = 12 * 60;

// ?mode=morning : brief, economy events and unusual activity (before the 09:00 pre-open).
// ?mode=weekly  : the Saturday weekly report.
// Default (evening): the same as morning plus every holding explained in plain words.
const handler = createJobRoute('notify', async (request) => {
  const db = getServiceClient();
  const today = todaySLT();
  const mode = request.nextUrl.searchParams.get('mode');
  if (mode === 'weekly') return runWeekly(today);
  const isMorning = mode === 'morning';
  const force = request.nextUrl.searchParams.get('force') === '1';
  if (isMorning && !force && minutesOfDaySLT() > MORNING_DIGEST_CUTOFF_MINUTES) {
    return { processed: 0, note: 'morning digest skipped: started after 12:00 SLT' };
  }

  const [{ data: brief }, { data: holdings }, { data: watchlist }] = await Promise.all([
    db.from('market_brief').select('headline, summary, mood').eq('brief_date', today).maybeSingle(),
    db.from('holdings').select('stock_id'),
    db.from('watchlist').select('stock_id'),
  ]);
  const heldIds = new Set<number>((holdings ?? []).map((row) => row.stock_id));
  const watchedIds = new Set<number>((watchlist ?? []).map((row) => row.stock_id));
  const trackedIds = new Set<number>([...heldIds, ...watchedIds]);

  const { data: trackedStocks } = trackedIds.size > 0 ? await db.from('stocks').select('id, symbol, sector').in('id', Array.from(trackedIds)) : { data: [] };
  const lookbackDays = isMorning ? MORNING_LOOKBACK_DAYS : EVENING_LOOKBACK_DAYS;

  const [explanations, macroEvents, activity, personal, directorDealings, newResults, whaleDigest, healthProblems, breadth, connected, footprints] = await Promise.all([
    isMorning ? Promise.resolve({ holdings: [], watchlist: [] }) : loadExplanations(heldIds, watchedIds, today),
    loadMacroEvents(lookbackDays, (trackedStocks ?? []) as TrackedStockInfo[], heldIds),
    loadActivity(addDays(today, -lookbackDays), trackedIds).then((items) => onlyUnsentActivity(items, today)),
    loadPersonalBlocks(isMorning, today),
    loadDirectorDealings(addDays(today, -lookbackDays), trackedIds),
    loadNewResults(trackedIds),
    loadWhaleDigest(addDays(today, -lookbackDays), today),
    isMorning ? Promise.resolve([]) : loadHealthProblems(),
    isMorning ? loadBreadthLine() : Promise.resolve(null),
    isMorning ? Promise.resolve([]) : loadConnectedLines(heldIds, addDays(today, -lookbackDays)),
    isMorning ? Promise.resolve([]) : loadFootprintLines(),
  ]);

  const blocks = buildDigestBlocks({
    mode: isMorning ? 'morning' : 'evening',
    date: today,
    brief,
    holdings: explanations.holdings,
    watchlist: explanations.watchlist,
    macroEvents,
    activity,
    brokenRules: personal.brokenRules,
    comingUp: personal.comingUp,
    maturities: personal.maturities,
    directorDealings,
    newResults: newResults.map((row) => resultsText(row.figures)),
    whaleMoves: whaleDigest.lines,
    footprints,
    healthProblems,
    breadth,
    connected,
  });
  const messages = packMessages(blocks);

  if (!telegramConfigured()) return { processed: 0, note: 'Telegram not configured; digest not sent' };
  await sendTelegramMessages(messages, { formatted: true });
  // Only after a successful send, so a failed send repeats the results next time.
  await markResultsSent(db, newResults.map((row) => row.reportId));
  await markMovesAlerted(whaleDigest.newestCreatedAt);
  // The digest is out, so a problem here must not fail the job: at worst the next digest repeats the activity.
  await markActivitySent(activity, today).catch((error) => console.error('digest mark activity', error));
  // The push only says the digest is in Telegram, so it goes after a successful Telegram send. Never fails the job.
  const push = await pushToOwner(await resolveOwner(db).catch(() => null), 'digests', digestPush(isMorning ? 'morning' : 'evening', brief?.headline));
  const resultsNote = newResults.length > 0 ? `; ${newResults.length} new result(s)` : '';
  return { processed: messages.length, note: `${messages.length} message(s)${resultsNote}${pushNote(push)}` };
});

export { handler as GET, handler as POST };
