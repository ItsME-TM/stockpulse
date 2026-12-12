// Single-quarter results from CSE interim reports. Reports give figures for the financial year so far (3, 6, 9 or
// 12 months), so one quarter = this report's figure minus the previous report's in the same financial year. Pure.

export interface QuarterReportInput {
  period_end: string | null;
  months: number | null;
  revenue_cumulative: number | null;
  revenue_cumulative_prior: number | null;
  profit_cumulative: number | null;
  profit_cumulative_prior: number | null;
}

export interface QuarterFigures {
  periodEnd: string; // YYYY-MM-DD
  label: string; // "Mar 26"
  revenue: number | null;
  revenuePrior: number | null; // same quarter last year
  profit: number | null;
  profitPrior: number | null;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const QUARTERS_SHOWN = 8;

function monthIndex(date: string): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

function difference(current: number | null, earlier: number | null | undefined): number | null {
  if (current === null) return null;
  if (earlier === undefined) return null; // the earlier report in this year is missing
  if (earlier === null) return null;
  return current - earlier;
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function quarterlyResults(reports: QuarterReportInput[], shown = QUARTERS_SHOWN): QuarterFigures[] {
  // Key each report by financial year (the month it started) and months covered; a later duplicate (restated) wins.
  const byKey = new Map<string, QuarterReportInput & { periodEnd: string; months: number }>();
  for (const report of reports) {
    const months = toNumber(report.months);
    if (!report.period_end || months === null || ![3, 6, 9, 12].includes(months)) continue;
    const yearStart = monthIndex(report.period_end) - months + 1;
    byKey.set(`${yearStart}:${months}`, { ...report, periodEnd: report.period_end, months });
  }

  const quarters: QuarterFigures[] = [];
  for (const [key, report] of byKey) {
    const yearStart = key.split(':')[0];
    const earlier = report.months === 3 ? null : byKey.get(`${yearStart}:${report.months - 3}`);
    if (report.months > 3 && !earlier) continue; // can't split out this quarter
    const pick = (field: keyof QuarterReportInput) => toNumber(report[field]);
    const pickEarlier = (field: keyof QuarterReportInput) => (earlier ? toNumber(earlier[field]) : 0);
    const month = monthIndex(report.periodEnd);
    quarters.push({
      periodEnd: report.periodEnd,
      label: `${MONTH_NAMES[month % 12]} ${String(Math.floor(month / 12)).slice(2)}`,
      revenue: difference(pick('revenue_cumulative'), pickEarlier('revenue_cumulative')),
      revenuePrior: difference(pick('revenue_cumulative_prior'), pickEarlier('revenue_cumulative_prior')),
      profit: difference(pick('profit_cumulative'), pickEarlier('profit_cumulative')),
      profitPrior: difference(pick('profit_cumulative_prior'), pickEarlier('profit_cumulative_prior')),
    });
  }
  return quarters
    .filter((quarter) => quarter.revenue !== null || quarter.profit !== null)
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd))
    .slice(-shown);
}
