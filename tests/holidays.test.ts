import { describe, expect, it } from 'vitest';
import { Holiday, holidayWarning, holidayWindow, parseCbslHolidays, parseGoogleHolidays, planHolidays } from '@/lib/holidays/holidays';

// The Central Bank's 2027 page, as served on 2026-12-27.
const ROWS_2027: [string, string][] = [
  ['15 January, Friday', 'Tamil Thai Pongal Day    B. P. M.'],
  ['22 January, Friday', 'Duruthu Full Moon Poya Day    B. P.'],
  [' ', ' '],
  ['04 February, Thursday', 'Independence Day    B. P. M. '],
  ['20 February, Saturday', 'Navam Full Moon Poya Day    B. P.'],
  ['06 March, Saturday', 'Mahasivarathri Day    B. P.'],
  ['10 March, Wednesday', 'Eid-Ul-Fitr (Ramazan Festival Day)    B. P.'],
  ['22 March, Monday', 'Medin Full Moon Poya Day    B. P.'],
  ['26 March, Friday', 'Good Friday    B. P.'],
  ['13 April, Tuesday', 'Day prior to Sinhala &amp; Tamil New Year Day    B. P. M. '],
  ['14 April, Wednesday', 'Sinhala &amp; Tamil New Year Day    B. P. M.'],
  ['20 April, Tuesday', 'Bak Full Moon Poya Day    B. P.'],
  ['01 May, Saturday', 'May Day (International Workers’ Day)    B. P. M. '],
  ['17 May, Monday', 'Eid-Ul-Allha (Hadji Festival Day)    B. P.'],
  ['19 May, Wednesday', 'Vesak Full Moon Poya Day    B. P. '],
  ['20 May, Thursday', 'Day following Vesak Full Moon Poya Day    B. P. M.'],
  ['18 June, Friday', 'Poson Full Moon Poya Day    B. P.'],
  ['18 July, Sunday', 'Esala Full Moon Poya Day    B. P.'],
  ['15 August, Sunday', "Milad-Un-Nabi (Holy Prophet's Birthday)     B. P. M."],
  ['16 August, Monday', 'Nikini Full Moon Poya Day    B. P.'],
  ['15 September, Wednesday', 'Binara Full Moon Poya Day    B. P.'],
  ['15 October, Friday', 'Vap Full Moon Poya Day    B. P.'],
  ['28 October, Thursday', 'Deepawali Festival Day    B. P. '],
  ['13 November, Saturday', 'Ill Full Moon Poya Day    B. P.'],
  ['13 December, Monday', 'Unduwap Full Moon Poya Day    B. P.'],
  ['25 December, Saturday', 'Christmas Day    B. P. M.'],
];
const page = (rows: [string, string][]) =>
  `<table border="0"><tbody><tr><td>\n<h3>Date</h3>\n</td>\n<td>\n<h3>Description</h3>\n</td>\n</tr>${rows
    .map(([date, name]) => `<tr><td>${date}</td>\n<td>${name}</td>\n</tr>`)
    .join('')}<tr><td colspan="2">B – Bank Holiday</td></tr></tbody></table>`;

const vevent = (day: string, name: string, description: string) =>
  `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${day}\r\nSUMMARY:${name}\r\nDESCRIPTION:${description}\r\nEND:VEVENT\r\n`;

describe('window', () => {
  it('runs from the 1st of this month to the end of the month 12 months on', () => {
    expect(holidayWindow('2026-12-27')).toEqual({ from: '2026-12-01', to: '2027-12-31', years: [2026, 2027] });
    expect(holidayWindow('2027-02-01')).toEqual({ from: '2027-02-01', to: '2028-02-29', years: [2027, 2028] });
  });
});

describe('Central Bank list', () => {
  it('reads all 25 days with clean names', () => {
    const holidays = parseCbslHolidays(page(ROWS_2027), 2027);
    expect(holidays).toHaveLength(25);
    expect(holidays[0]).toEqual({ date: '2027-01-15', name: 'Tamil Thai Pongal Day' });
    expect(holidays).toContainEqual({ date: '2027-04-14', name: 'Sinhala & Tamil New Year Day' });
    expect(holidays).toContainEqual({ date: '2027-05-20', name: 'Day following Vesak Full Moon Poya Day' });
  });

  it('reads the older "December 25, Friday" order', () => {
    const flipped = ROWS_2027.map(([date, name]): [string, string] => [date.replace(/^(\d+) (\w+),/, '$2 $1,'), name]);
    expect(parseCbslHolidays(page(flipped), 2027)).toHaveLength(25);
  });

  it('drops a date whose weekday is wrong, and refuses a page for another year or a part list', () => {
    const typo = ROWS_2027.map(([date, name]): [string, string] => [date.replace('15 January, Friday', '16 January, Friday'), name]);
    expect(parseCbslHolidays(page(typo), 2027)).toHaveLength(24);
    expect(parseCbslHolidays(page(ROWS_2027), 2026)).toEqual([]);
    expect(parseCbslHolidays(page(ROWS_2027.slice(0, 5)), 2027)).toEqual([]);
    expect(parseCbslHolidays('<h1>Page not found</h1>', 2028)).toEqual([]);
  });
});

describe('Google calendar', () => {
  it('keeps certain public holidays only', () => {
    const ics =
      vevent('20280203', 'Navam Full Moon Poya Day', 'Public holiday') +
      vevent('20280214', "Valentine's Day", 'Observance\\nTo hide observances\\, go to Google Calendar Settings > Holidays in\r\n  Sri Lanka') +
      vevent('20280227', 'Eid al-Fitr (tentative)', 'Public holiday\\nDate is tentative and may change.');
    expect(parseGoogleHolidays(ics)).toEqual([{ date: '2028-02-03', name: 'Navam Full Moon Poya Day' }]);
  });
});

describe('plan', () => {
  const official: Holiday[] = [
    { date: '2027-01-15', name: 'Thai Pongal' },
    { date: '2027-05-01', name: 'Vesak' },
    { date: '2027-05-01', name: 'May Day' },
  ];
  const google: Holiday[] = [
    { date: '2027-05-02', name: 'Only on Google' },
    { date: '2028-01-11', name: 'Duruthu' },
    { date: '2028-06-06', name: 'Too far ahead' },
  ];

  it('uses the official list, Google only for a year without one, and stays inside the window', () => {
    const plan = planHolidays('2027-02-01', new Map([[2027, official]]), google);
    expect(plan).toEqual({ holidays: [{ date: '2027-05-01', name: 'Vesak / May Day' }, { date: '2028-01-11', name: 'Duruthu' }], fromGoogle: [2028], missing: [] });
  });

  it('warns about a gap in this year, and about next year only from October', () => {
    const plan = (missing: number[], fromGoogle: number[] = []) => ({ holidays: [], fromGoogle, missing });
    expect(holidayWarning('2027-02-01', plan([2028]))).toBeUndefined();
    expect(holidayWarning('2027-10-01', plan([2028]))).toMatch(/2028/);
    expect(holidayWarning('2027-02-01', plan([2027, 2028]))).toMatch(/2027/);
    expect(holidayWarning('2027-02-01', plan([], [2027]))).toMatch(/Central Bank/);
  });

  it('says which years nobody has', () => {
    expect(planHolidays('2027-02-01', new Map(), []).missing).toEqual([2027, 2028]);
  });
});
