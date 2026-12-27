// Sri Lankan public holidays, read from the Central Bank's yearly list, with Google's public holiday calendar as the
// backup for a year the Central Bank has not published yet. Pure: app/api/jobs/holidays does the fetching and saving.
// The CSE closes on these days. Days the CSE closes for on its own (an extra holiday declared later) are not in
// either list: add those to market_holidays by hand; the job never changes or deletes a saved row.

export interface Holiday {
  date: string; // YYYY-MM-DD
  name: string;
}

export const MONTHS_AHEAD = 12;
const MIN_YEAR_ROWS = 15; // a full year has about 25; fewer means the page changed or is not filled in yet
const MAX_NAME_CHARS = 120;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export const GOOGLE_HOLIDAYS_URL = 'https://calendar.google.com/calendar/ical/en.lk%23holiday%40group.v.calendar.google.com/public/basic.ics';

export function cbslHolidaysUrl(year: number): string {
  return `https://www.cbsl.gov.lk/en/about/about-the-bank/bank-holidays-${year}`;
}

// The first day of this month to the last day of the month 12 months from now.
export function holidayWindow(today: string): { from: string; to: string; years: number[] } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)); // 1-12
  const lastDay = new Date(Date.UTC(year, month - 1 + MONTHS_AHEAD + 1, 0));
  const to = lastDay.toISOString().slice(0, 10);
  return { from: `${today.slice(0, 7)}-01`, to, years: [year, lastDay.getUTCFullYear()] };
}

function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&#0?39;|&rsquo;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// YYYY-MM-DD, or null when the day does not exist or its weekday does not match the one printed beside it.
function checkedDate(year: number, month: number, day: number, weekday: string): string | null {
  const date = new Date(Date.UTC(year, month, day));
  if (month < 0 || date.getUTCMonth() !== month || WEEKDAYS[date.getUTCDay()] !== weekday.toLowerCase()) return null;
  return date.toISOString().slice(0, 10);
}

// The Central Bank's table: "15 January, Friday" (2027) or "December 25, Friday" (2026), then "Christmas Day B. P. M.".
// Returns [] when the page is not the full list, so half a page is never taken for a whole year.
export function parseCbslHolidays(html: string, year: number): Holiday[] {
  const holidays: Holiday[] = [];
  for (const [, dateCell, nameCell] of html.matchAll(/<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)) {
    const match = cellText(dateCell).match(/^(?:(\d{1,2})\s+([a-z]+)|([a-z]+)\s+(\d{1,2}))\s*,?\s*([a-z]+day)$/i);
    if (!match) continue;
    const month = MONTHS.indexOf((match[2] ?? match[3]).toLowerCase());
    const date = checkedDate(year, month, Number(match[1] ?? match[4]), match[5]);
    // "B. P. M." after the name says which kind of holiday it is.
    const name = cellText(nameCell).replace(/(?:\s*\b[BPM]\s*\.)+\s*$/, '').trim();
    if (date && name) holidays.push({ date, name: name.slice(0, MAX_NAME_CHARS) });
  }
  return holidays.length >= MIN_YEAR_ROWS ? holidays : [];
}

// Google's calendar mixes in days nobody has off (Valentine's Day), marked "Observance", and guesses for days that
// follow the moon sighting, marked "tentative". Only certain public holidays are used.
export function parseGoogleHolidays(ics: string): Holiday[] {
  const holidays: Holiday[] = [];
  for (const event of ics.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)) {
    const field = (name: string) => event.match(new RegExp(`^${name}[^:\\r\\n]*:(.*)$`, 'm'))?.[1].trim() ?? '';
    const day = field('DTSTART').match(/^(\d{4})(\d{2})(\d{2})/);
    const name = field('SUMMARY').replace(/\\([,;\\])/g, '$1');
    const description = field('DESCRIPTION');
    if (!day || !name || !/^public holiday/i.test(description) || /tentative/i.test(name + description)) continue;
    holidays.push({ date: `${day[1]}-${day[2]}-${day[3]}`, name: name.slice(0, MAX_NAME_CHARS) });
  }
  return holidays;
}

const NEXT_YEAR_DUE_MONTH = 10; // next year's official list comes out around the middle of the year

// What to warn about: a gap in this year's list, or next year's still missing from October on. Earlier than that,
// nobody has published next year's list yet, and a later monthly run picks it up.
export function holidayWarning(today: string, plan: HolidayPlan): string | undefined {
  const [thisYear, nextYear] = holidayWindow(today).years;
  if (plan.missing.includes(thisYear)) return `no holiday list found for ${thisYear}`;
  if (plan.fromGoogle.includes(thisYear)) return `the Central Bank's ${thisYear} holiday list could not be read; Google's calendar was used`;
  if (plan.missing.includes(nextYear) && Number(today.slice(5, 7)) >= NEXT_YEAR_DUE_MONTH) return `no holiday list found for ${nextYear}`;
  return undefined;
}

export interface HolidayPlan {
  holidays: Holiday[]; // one per date, in date order
  fromGoogle: number[]; // years taken from the backup
  missing: number[]; // years neither source had
}

// Each year from the Central Bank if it has it, else from Google; then only the days inside the window.
export function planHolidays(today: string, cbsl: Map<number, Holiday[]>, google: Holiday[]): HolidayPlan {
  const { from, to, years } = holidayWindow(today);
  const byDate = new Map<string, Holiday>();
  const fromGoogle: number[] = [];
  const missing: number[] = [];
  for (const year of years) {
    let list = cbsl.get(year) ?? [];
    if (list.length === 0) {
      list = google.filter((holiday) => holiday.date.startsWith(`${year}-`));
      (list.length > 0 ? fromGoogle : missing).push(year);
    }
    for (const holiday of list) {
      if (holiday.date < from || holiday.date > to) continue;
      const same = byDate.get(holiday.date); // Vesak and May Day fell on one day in 2026
      byDate.set(holiday.date, same ? { ...same, name: `${same.name} / ${holiday.name}`.slice(0, MAX_NAME_CHARS) } : holiday);
    }
  }
  return { holidays: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), fromGoogle, missing };
}
