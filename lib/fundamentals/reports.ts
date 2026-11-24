// Pure helpers for choosing which CSE interim reports to read.

export interface ReportRef {
  reportId: number;
  title: string;
  periodEnd: string | null; // YYYY-MM-DD
  uploadedAt: string | null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// "30th September 2026", "June 30,2025", "30-06-2025", "30/06/2025", "30.06.2019" -> YYYY-MM-DD.
// Used only when CSE leaves manualDate empty.
export function periodEndFromTitle(title: string): string | null {
  const numeric = title.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (numeric) return isoDate(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));

  const dayFirst = title.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*,?\s*(\d{4})/i);
  if (dayFirst && MONTHS[dayFirst[2].toLowerCase()]) return isoDate(Number(dayFirst[3]), MONTHS[dayFirst[2].toLowerCase()], Number(dayFirst[1]));

  const monthFirst = title.match(/([a-z]{3})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})/i);
  if (monthFirst && MONTHS[monthFirst[1].toLowerCase()]) return isoDate(Number(monthFirst[3]), MONTHS[monthFirst[1].toLowerCase()], Number(monthFirst[2]));
  return null;
}

// Errata notices only list corrections, not full statements.
export function isPartialReport(title: string): boolean {
  return /errata|corrigendum|notice of correction/i.test(title);
}

// The newest full report; when two cover the same period, the one uploaded last (e.g. a revised version).
export function latestReport<T extends ReportRef>(reports: T[]): T | null {
  const usable = reports.filter((report) => report.periodEnd && !isPartialReport(report.title));
  usable.sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? '') || (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));
  return usable[0] ?? null;
}

// The financial year end before a report: a 6-month report to 30 Sep 2026 -> 31 Mar 2026 (as YYYY-MM).
export function previousYearEndMonth(periodEnd: string, months: number): string {
  const date = new Date(periodEnd + 'T00:00:00Z');
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 7);
}

// The full-year (year-end) report the trailing 12-month figures need, matched by month.
export function reportForMonth<T extends ReportRef>(reports: T[], yearMonth: string): T | null {
  return latestReport(reports.filter((report) => report.periodEnd?.startsWith(yearMonth)));
}
