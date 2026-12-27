// Job: Sri Lankan public holidays from this month to 12 months ahead -> market_holidays, so the trading-day jobs skip
// them. Started once a month by .github/workflows/holidays.yml. Only adds dates that are not saved yet: rows you added
// or renamed by hand stay as they are.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { todaySLT } from '@/lib/dates';
import { fetchText } from '@/lib/scraping/fetcher';
import { cbslHolidaysUrl, GOOGLE_HOLIDAYS_URL, Holiday, holidayWindow, parseCbslHolidays, parseGoogleHolidays, planHolidays } from '@/lib/holidays/holidays';

export const maxDuration = 60;

const RETRIES = 1; // keeps two slow pages inside the time limit

async function readOrEmpty(url: string, parse: (text: string) => Holiday[]): Promise<Holiday[]> {
  try {
    return parse(await fetchText(url, { retries: RETRIES }));
  } catch (error) {
    console.error('holidays', url, error);
    return [];
  }
}

const handler = createJobRoute('holidays', async () => {
  const today = todaySLT();
  const { from, to, years } = holidayWindow(today);
  const [google, ...lists] = await Promise.all([
    readOrEmpty(GOOGLE_HOLIDAYS_URL, parseGoogleHolidays),
    ...years.map((year) => readOrEmpty(cbslHolidaysUrl(year), (html) => parseCbslHolidays(html, year))),
  ]);
  const plan = planHolidays(today, new Map(years.map((year, index) => [year, lists[index]])), google);
  if (plan.holidays.length === 0) throw new Error('No holidays found: the Central Bank page and the Google calendar both gave nothing.');

  const { data, error } = await getServiceClient()
    .from('market_holidays')
    .upsert(plan.holidays.map((holiday) => ({ holiday_date: holiday.date, name: holiday.name })), { onConflict: 'holiday_date', ignoreDuplicates: true })
    .select('holiday_date');
  throwIfWriteFailed(error, 'Saving market holidays');

  const added = data?.length ?? 0;
  const note = [
    `${from} to ${to}: ${plan.holidays.length} holidays found, ${added} new`,
    plan.fromGoogle.length > 0 ? `${plan.fromGoogle.join(', ')} from Google (Central Bank list not readable; festivals that depend on the moon are left out until it is)` : '',
  ]
    .filter(Boolean)
    .join('; ');
  // This year's official list should always be there; next year's comes out around the middle of the year.
  const thisYearFromBackup = plan.fromGoogle.includes(years[0]);
  const warning = [
    plan.missing.length > 0 ? `no holiday list found for ${plan.missing.join(', ')}` : '',
    thisYearFromBackup ? `the Central Bank's ${years[0]} holiday list could not be read` : '',
  ]
    .filter(Boolean)
    .join('; ');
  return { processed: added, note, warning: warning || undefined };
});

export { handler as GET, handler as POST };
