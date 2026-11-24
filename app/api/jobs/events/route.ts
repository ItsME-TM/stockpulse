import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStocks } from '@/lib/db/tracked';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, todaySLT } from '@/lib/dates';
import { Deadline } from '@/lib/jobs/deadline';
import {
  CseAnnouncementSummary,
  eventKindForCategory,
  fetchCompanyAnnouncementSummaries,
  fetchEventDetail,
  fetchRecentAnnouncementSummaries,
} from '@/lib/sources/cse';
import { stockIdForBase } from '@/lib/events/calendar';

export const maxDuration = 60;

const HISTORY_DAYS = 400; // a year of dividends (for the income estimate) plus slack
const TIME_PER_CALL_MS = 3_000;
const KEEP_FOR_LISTS_MS = 15_000; // stop listing companies early enough to fetch some details in the same run

// Dividends, AGMs and rights issues from CSE announcements -> corporate_events.
// Recent announcements for the whole market, plus the last year for every held or watched stock.
// Details (XD date, amount ...) are fetched only for announcements not saved yet, so later runs are quick.
const handler = createJobRoute('events', async () => {
  const deadline = new Deadline();
  const db = getServiceClient();
  const since = addDays(todaySLT(), -HISTORY_DAYS);

  const candidates = new Map<number, CseAnnouncementSummary>();
  function keep(summary: CseAnnouncementSummary) {
    if (!eventKindForCategory(summary.category)) return;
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
  const { data: saved } = ids.length > 0 ? await db.from('corporate_events').select('announcement_id').in('announcement_id', ids) : { data: [] };
  const savedIds = new Set((saved ?? []).map((row) => Number(row.announcement_id)));
  const missing = ids.filter((id) => !savedIds.has(id));

  const { data: stocks } = await db.from('stocks').select('id, symbol').eq('is_active', true);
  let processed = 0;
  let unmatched = 0;
  for (const announcementId of missing) {
    if (!deadline.hasTimeFor(TIME_PER_CALL_MS)) break;
    processed += 1;
    const summary = candidates.get(announcementId) as CseAnnouncementSummary;
    const detail = await fetchEventDetail(announcementId).catch(() => null);
    const stockId = stockIdForBase(stocks ?? [], detail?.symbolBase ?? null);
    if (!detail || stockId === null) {
      unmatched += 1; // e.g. a debenture-only company that is not in our stock list
      continue;
    }
    const { error } = await db.from('corporate_events').upsert({
      announcement_id: announcementId,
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
  }

  // Unmatched announcements are retried each run; they are few, and a newly listed stock may match later.
  const note = `${candidates.size} calendar announcements found; ${unmatched} not matched to a stock`;
  return { processed, remaining: missing.length - processed, note };
});

export { handler as GET, handler as POST };
