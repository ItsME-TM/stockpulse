// Job: CSE announcements -> dividends, AGMs and other corporate events, plus director dealings.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStocks } from '@/lib/db/tracked';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, todaySLT } from '@/lib/dates';
import { Deadline } from '@/lib/jobs/deadline';
import {
  CseAnnouncementSummary,
  directorDealingFromReply,
  eventDetailFromReply,
  eventKindForCategory,
  fetchAnnouncementDetail,
  fetchCompanyAnnouncementSummaries,
  fetchRecentAnnouncementSummaries,
  isDirectorDealingCategory,
} from '@/lib/sources/cse';
import { stockIdForBase } from '@/lib/events/calendar';
import { totalsFromTrades } from '@/lib/directors/dealings';

export const maxDuration = 60;

const HISTORY_DAYS = 1100; // three years of dividends: the income plan checks how steadily each company pays
const TIME_PER_CALL_MS = 3_000;
const KEEP_FOR_LISTS_MS = 15_000; // stop listing companies early enough to fetch some details in the same run

type StockRef = { id: number; symbol: string };
type SaveResult = 'saved' | 'unmatched';

async function saveCalendarEvent(summary: CseAnnouncementSummary, reply: unknown, stocks: StockRef[]): Promise<SaveResult> {
  const detail = eventDetailFromReply(reply);
  const stockId = stockIdForBase(stocks, detail?.symbolBase ?? null);
  if (!detail || stockId === null) return 'unmatched'; // e.g. a debenture-only company that is not in our stock list
  const { error } = await getServiceClient().from('corporate_events').upsert({
    announcement_id: summary.announcementId,
    stock_id: stockId,
    kind: eventKindForCategory(summary.category),
    category: summary.category,
    announced_on: summary.announcedOn,
    xd_date: detail.xdDate,
    payment_date: detail.paymentDate,
    event_date: detail.eventDate,
    amount_per_share: detail.amountPerShare,
    remarks: detail.remarks,
    url: detail.url,
  });
  throwIfWriteFailed(error, 'Saving corporate event');
  return 'saved';
}

async function saveDirectorDealing(summary: CseAnnouncementSummary, reply: unknown, stocks: StockRef[]): Promise<SaveResult> {
  const dealing = directorDealingFromReply(reply);
  const stockId = stockIdForBase(stocks, dealing?.symbolBase ?? null);
  if (!dealing || stockId === null) return 'unmatched';
  const totals = totalsFromTrades(dealing.trades);
  const { error } = await getServiceClient().from('director_dealings').upsert({
    announcement_id: summary.announcementId,
    stock_id: stockId,
    announced_on: dealing.announcedOn ?? summary.announcedOn,
    director_names: dealing.directorNames,
    director_role: dealing.directorRole,
    own_account: dealing.ownAccount,
    related_party: dealing.relatedParty,
    bought_shares: totals.boughtShares,
    bought_value: totals.boughtValue,
    sold_shares: totals.soldShares,
    sold_value: totals.soldValue,
    first_trade_date: totals.firstTradeDate,
    last_trade_date: totals.lastTradeDate,
    trades: dealing.trades,
    url: dealing.url,
  });
  throwIfWriteFailed(error, 'Saving director dealing');
  return 'saved';
}

async function savedAnnouncementIds(ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const db = getServiceClient();
  const [{ data: events }, { data: dealings }] = await Promise.all([
    db.from('corporate_events').select('announcement_id').in('announcement_id', ids),
    db.from('director_dealings').select('announcement_id').in('announcement_id', ids),
  ]);
  return new Set([...(events ?? []), ...(dealings ?? [])].map((row) => Number(row.announcement_id)));
}

// Dividends, AGMs, rights issues -> corporate_events; director dealings -> director_dealings. All from CSE announcements:
// recent ones for the whole market, plus the last year for every held or watched stock.
// Details are fetched only for announcements not saved yet, so later runs are quick.
const handler = createJobRoute('events', async () => {
  const deadline = new Deadline();
  const db = getServiceClient();
  const since = addDays(todaySLT(), -HISTORY_DAYS);

  const candidates = new Map<number, CseAnnouncementSummary>();
  function keep(summary: CseAnnouncementSummary) {
    const wanted = eventKindForCategory(summary.category) !== null || isDirectorDealingCategory(summary.category);
    if (!wanted) return;
    if (summary.announcedOn && summary.announcedOn < since) return;
    candidates.set(summary.announcementId, summary);
  }

  (await fetchRecentAnnouncementSummaries()).forEach(keep);
  for (const stock of await getTrackedStocks()) {
    if (!deadline.hasTimeFor(KEEP_FOR_LISTS_MS)) break;
    try {
      (await fetchCompanyAnnouncementSummaries(stock.symbol)).forEach(keep);
    } catch (error) {
      console.error('events list', stock.symbol, error);
    }
  }

  const ids = Array.from(candidates.keys());
  const savedIds = await savedAnnouncementIds(ids);
  const missing = ids.filter((id) => !savedIds.has(id));

  const { data: stocks } = await db.from('stocks').select('id, symbol').eq('is_active', true);
  let processed = 0;
  let unmatched = 0;
  for (const announcementId of missing) {
    if (!deadline.hasTimeFor(TIME_PER_CALL_MS)) break;
    processed += 1;
    const summary = candidates.get(announcementId) as CseAnnouncementSummary;
    const reply = await fetchAnnouncementDetail(announcementId).catch(() => null);
    const save = isDirectorDealingCategory(summary.category) ? saveDirectorDealing : saveCalendarEvent;
    const result = await save(summary, reply, stocks ?? []);
    if (result === 'unmatched') unmatched += 1;
  }

  // Unmatched announcements are retried each run; they are few, and a newly listed stock may match later.
  const note = `${candidates.size} calendar / director announcements found; ${unmatched} not matched to a stock`;
  return { processed, remaining: missing.length - processed, note };
});

export { handler as GET, handler as POST };
