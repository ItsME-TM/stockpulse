// Job (every 15 min while the market is open): live prices from CSE, Telegram alert (and a phone push) when a stop, target,
// trailing stop or big move triggers, plus today's important CSE disclosures (your stocks, take-overs, investors you follow).
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, minutesOfDaySLT, todaySLT } from '@/lib/dates';
import { fetchAnnouncements, fetchTradeSummary } from '@/lib/sources/cse';
import { resolveOwner } from '@/lib/db/owner';
import { loadRules } from '@/lib/rules/load';
import { loadHoldingPeaks } from '@/lib/rules/technical-load';
import { sendTelegramMessages, telegramConfigured } from '@/lib/notify/telegram';
import { alertMessage, currentPlans, findIntradayAlerts, HeldStock, IntradayAlert, isTradingTime, LivePrice } from '@/lib/alerts/intraday';
import { disclosureAlerts } from '@/lib/alerts/disclosures';
import { NamedStock } from '@/lib/activity/disclosures';
import { getTrackedStockIds } from '@/lib/db/tracked';
import { loadWhaleHoldings, loadWhales } from '@/lib/whales/load';
import { pushConfigured, pushNote, pushToOwner } from '@/lib/push/send';
import { alertsPush } from '@/lib/push/messages';

export const maxDuration = 60;

const KEEP_SENT_DAYS = 30;

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function loadActiveStocks(): Promise<NamedStock[]> {
  const { data } = await getServiceClient().from('stocks').select('id, symbol, name').eq('is_active', true);
  return (data ?? []).map((row) => ({ id: Number(row.id), symbol: row.symbol, name: row.name }));
}

// Live prices keyed by our stock id (CSE's own ids differ, so match on the symbol).
async function loadLivePrices(stocks: NamedStock[]): Promise<Map<number, LivePrice>> {
  const trades = await fetchTradeSummary();
  const idBySymbol = new Map<string, number>(stocks.map((stock) => [stock.symbol, stock.id]));
  const live = new Map<number, LivePrice>();
  for (const trade of trades) {
    const stockId = idBySymbol.get(trade.symbol);
    if (stockId === undefined || trade.close === null) continue;
    live.set(stockId, { price: trade.close, changePct: trade.changePct });
  }
  return live;
}

async function loadOwnerPlans(owner: string) {
  const db = getServiceClient();
  const [rules, { data: holdings }, { data: buys }] = await Promise.all([
    loadRules(db, owner),
    db.from('holdings').select('stock_id, avg_cost, stocks(symbol)').eq('user_id', owner),
    db.from('transactions').select('stock_id, trade_date, stop_price, target_price, stocks(symbol)').eq('user_id', owner).eq('kind', 'buy').or('stop_price.not.is.null,target_price.not.is.null'),
  ]);
  const symbolOf = (row: any) => (Array.isArray(row.stocks) ? row.stocks[0] : row.stocks)?.symbol ?? '?';
  const held: HeldStock[] = (holdings ?? []).map((row: any) => ({ stockId: row.stock_id, symbol: symbolOf(row), avgCost: Number(row.avg_cost) }));
  const planned = currentPlans(
    (buys ?? []).map((row: any) => ({
      stockId: row.stock_id,
      symbol: symbolOf(row),
      tradeDate: row.trade_date,
      stopPrice: numberOrNull(row.stop_price),
      targetPrice: numberOrNull(row.target_price),
    })),
    new Set(held.map((stock) => stock.stockId)),
  );
  // Trailing stops need each holding's highest close since you bought: only read when you have that rule.
  const hasTrailingStop = rules.some((rule) => rule.kind === 'trailing_stop_pct');
  const peaks = hasTrailingStop ? await loadHoldingPeaks(db, held.map((stock) => stock.stockId), owner) : undefined;
  return { rules, held, planned, peaks };
}

// Today's CSE announcements worth an alert now. Never fails the job: price alerts still go out.
async function loadDisclosureAlerts(owner: string, stocks: NamedStock[], today: string): Promise<IntradayAlert[]> {
  try {
    const db = getServiceClient();
    const [announcements, trackedIds, whales] = await Promise.all([fetchAnnouncements(), getTrackedStockIds(), loadWhales(db, owner)]);
    const whaleStockIds = new Map<number, string>();
    if (whales.length > 0) {
      for (const whale of await loadWhaleHoldings(db, whales)) {
        for (const holding of whale.holdings) {
          if (holding.inLatestList) whaleStockIds.set(holding.stockId, whale.name);
        }
      }
    }
    return disclosureAlerts({ announcements, stocks, trackedIds: new Set(trackedIds), whaleStockIds, whales, today });
  } catch (error) {
    console.error('intraday disclosures', error);
    return [];
  }
}

// Every 15 minutes during the CSE session: price alerts, journal stops/targets and big moves in your stocks,
// on live prices. One CSE call per run; each alert is sent once a day. ?force=1 runs outside trading hours too.
const handler = createJobRoute(
  'intraday',
  async (request) => {
    const force = request.nextUrl.searchParams.get('force') === '1';
    if (!force && !isTradingTime(minutesOfDaySLT())) return { processed: 0, note: 'outside trading hours' };
    const sendsTelegram = telegramConfigured();
    if (!sendsTelegram && !pushConfigured()) return { processed: 0, note: 'Telegram and phone push not configured' };

    const db = getServiceClient();
    const owner = await resolveOwner(db);
    if (!owner) return { processed: 0, note: 'no owner (set TELEGRAM_USER_ID)' };

    const today = todaySLT();
    const stocks = await loadActiveStocks();
    const [live, plans, disclosures, { data: sent }] = await Promise.all([
      loadLivePrices(stocks),
      loadOwnerPlans(owner),
      loadDisclosureAlerts(owner, stocks, today),
      db.from('alerts_sent').select('alert_key').eq('sent_on', today),
    ]);
    const alreadySent = new Set((sent ?? []).map((row) => row.alert_key as string));
    const fresh = [...findIntradayAlerts({ ...plans, live }), ...disclosures].filter((alert) => !alreadySent.has(alert.key));
    if (fresh.length === 0) return { processed: 0, note: `${live.size} live prices and ${disclosures.length} disclosure(s) checked; nothing new` };

    if (sendsTelegram) await sendTelegramMessages([alertMessage(fresh)]);
    // Best effort: a push problem never stops the Telegram alert or marking it sent.
    const push = await pushToOwner(owner, 'alerts', alertsPush(fresh));
    // Push only, and no phone took it: keep the alerts unsent so they go out once a phone is signed up.
    if (!sendsTelegram && push.sent === 0) return { processed: 0, note: `${fresh.length} alert(s) found, but no phone took the push${pushNote(push)}` };
    const { error } = await db.from('alerts_sent').upsert(fresh.map((alert) => ({ alert_key: alert.key, sent_on: today, message: alert.message })));
    throwIfWriteFailed(error, 'Saving sent alerts');
    await db.from('alerts_sent').delete().lt('sent_on', addDays(today, -KEEP_SENT_DAYS));
    const disclosureCount = fresh.filter((alert) => alert.key.startsWith('disclosure:')).length;
    return { processed: fresh.length, note: `${fresh.length} alert(s) sent, ${disclosureCount} of them disclosures${pushNote(push)}` };
  },
  { tradingDayOnly: true },
);

export { handler as GET, handler as POST };
