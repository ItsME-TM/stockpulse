// How much world-price history to fetch: a long first fetch (or ?backfill=1) fills two years for the dashboard charts,
// after that every run only re-fetches the last 3 months.
import { addDays } from '@/lib/dates';

export const DAILY_RANGE = '3mo'; // re-fetching 3 months each run also back-fills days we missed
export const BACKFILL_RANGE = '2y';
const WANTED_DAYS = 365; // the charts' 1Y range
const SLACK_DAYS = 14; // markets were closed on the very first day, or Yahoo starts a few days late

export function historyRange(earliestDate: string | null, today: string, force = false): string {
  if (force || earliestDate === null) return BACKFILL_RANGE;
  return earliestDate > addDays(today, -WANTED_DAYS + SLACK_DAYS) ? BACKFILL_RANGE : DAILY_RANGE;
}
