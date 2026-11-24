import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { addDays, todaySLT } from '@/lib/dates';
import { sendTelegramMessages, telegramConfigured } from '@/lib/notify/telegram';
import { AnalysisForExplain, Explanation, explainAnalysis } from '@/lib/notify/explain';
import { buildDigestBlocks, DigestActivity, DigestMacroEvent, packMessages } from '@/lib/notify/digest';
import { loadRecentMacroEvents } from '@/lib/macro/events';
import { eventLabel, getFactor, normalizeSector } from '@/lib/macro/factors';

const ANALYSIS_LOOKBACK_DAYS = 10;
const MORNING_LOOKBACK_DAYS = 4; // Monday morning still shows Friday's scan
const EVENING_LOOKBACK_DAYS = 1;
const MIN_SECTOR_STRENGTH = 2; // only clear effects in the message, mild ones stay on the website
const ACTIVITY_LABELS: Record<string, string> = {
  volume_spike: 'Volume spike',
  accumulation: 'Steady buying pattern',
  large_trades: 'Unusually large trades',
  breakout: 'Price breakout',
};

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

async function loadActivity(since: string, trackedIds: Set<number>): Promise<DigestActivity[]> {
  const db = getServiceClient();
  const { data } = await db
    .from('activity_signals')
    .select('stock_id, trade_date, signal_type, severity, risk_level, details, stocks(symbol, name)')
    .gte('trade_date', since)
    .order('trade_date', { ascending: false });

  // Keep the newest row per stock and signal type (a 4-day morning window can hold several days).
  const seen = new Set<string>();
  const items: DigestActivity[] = [];
  for (const row of (data ?? []) as any[]) {
    const key = `${row.stock_id}|${row.signal_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    const details = row.details ?? {};
    items.push({
      symbol: shortSymbol(stock?.symbol ?? '?'),
      name: stock?.name ?? '',
      label: details.label ?? ACTIVITY_LABELS[row.signal_type] ?? row.signal_type,
      reason: details.reason ?? '',
      severity: row.severity,
      riskLevel: row.risk_level,
      riskReasons: Array.isArray(details.risk_reasons) ? details.risk_reasons : [],
      isTracked: trackedIds.has(row.stock_id),
    });
  }
  // High severity first; the sort is stable, so newest stays first inside each group.
  return items.sort((a, b) => Number(b.severity === 'high') - Number(a.severity === 'high'));
}

// ?mode=morning : brief, economy events and unusual activity (before the 09:00 pre-open).
// Default (evening): the same plus every holding explained in plain words.
const handler = createJobRoute('notify', async (request) => {
  const db = getServiceClient();
  const today = todaySLT();
  const isMorning = request.nextUrl.searchParams.get('mode') === 'morning';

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

  const [explanations, macroEvents, activity] = await Promise.all([
    isMorning ? Promise.resolve({ holdings: [], watchlist: [] }) : loadExplanations(heldIds, watchedIds, today),
    loadMacroEvents(lookbackDays, (trackedStocks ?? []) as TrackedStockInfo[], heldIds),
    loadActivity(addDays(today, -lookbackDays), trackedIds),
  ]);

  const blocks = buildDigestBlocks({
    mode: isMorning ? 'morning' : 'evening',
    date: today,
    brief,
    holdings: explanations.holdings,
    watchlist: explanations.watchlist,
    macroEvents,
    activity,
  });
  const messages = packMessages(blocks);

  if (!telegramConfigured()) return { processed: 0, note: 'Telegram not configured; digest not sent' };
  await sendTelegramMessages(messages);
  return { processed: messages.length, note: `${messages.length} message(s)` };
});

export { handler as GET, handler as POST };
