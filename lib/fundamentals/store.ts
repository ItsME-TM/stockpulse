// Database side of the fundamentals feature (service client). Pure maths lives in compute.ts / reports.ts.
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { CseFinancialReport } from '@/lib/sources/cse';
import { computeFundamentals, ReportFigures } from './compute';
import { latestReport, periodEndFromTitle, previousYearEndMonth, reportForMonth } from './reports';

export const READ_STATUSES = ['ok', 'manual']; // reports whose numbers can be used

export interface ReportRow {
  report_id: number;
  stock_id: number;
  title: string;
  url: string;
  period_end: string | null;
  uploaded_at: string | null;
  status: string;
  attempts: number;
  currency: string | null;
  months: number | null;
  eps_cumulative: number | null;
  eps_cumulative_prior: number | null;
  revenue_cumulative: number | null;
  revenue_cumulative_prior: number | null;
  profit_cumulative: number | null;
  profit_cumulative_prior: number | null;
  equity: number | null;
  nav_per_share: number | null;
}

const REPORT_COLUMNS =
  'report_id, stock_id, title, url, period_end, uploaded_at, status, attempts, currency, months, eps_cumulative, eps_cumulative_prior, ' +
  'revenue_cumulative, revenue_cumulative_prior, profit_cumulative, profit_cumulative_prior, equity, nav_per_share';

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Postgres NUMERIC comes back as a string; turn the figures into numbers once, here.
function normaliseRow(row: Record<string, unknown>): ReportRow {
  return {
    report_id: Number(row.report_id),
    stock_id: Number(row.stock_id),
    title: String(row.title ?? ''),
    url: String(row.url ?? ''),
    period_end: (row.period_end as string | null) ?? null,
    uploaded_at: (row.uploaded_at as string | null) ?? null,
    status: String(row.status ?? 'listed'),
    attempts: Number(row.attempts ?? 0),
    currency: (row.currency as string | null) ?? null,
    months: toNumberOrNull(row.months),
    eps_cumulative: toNumberOrNull(row.eps_cumulative),
    eps_cumulative_prior: toNumberOrNull(row.eps_cumulative_prior),
    revenue_cumulative: toNumberOrNull(row.revenue_cumulative),
    revenue_cumulative_prior: toNumberOrNull(row.revenue_cumulative_prior),
    profit_cumulative: toNumberOrNull(row.profit_cumulative),
    profit_cumulative_prior: toNumberOrNull(row.profit_cumulative_prior),
    equity: toNumberOrNull(row.equity),
    nav_per_share: toNumberOrNull(row.nav_per_share),
  };
}

export async function loadReportsForStock(stockId: number): Promise<ReportRow[]> {
  const db = getServiceClient();
  const { data } = await db.from('financial_reports').select(REPORT_COLUMNS).eq('stock_id', stockId);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(normaliseRow);
}

function asRef(row: ReportRow) {
  return { ...row, reportId: row.report_id, periodEnd: row.period_end, uploadedAt: row.uploaded_at };
}

function asFigures(row: ReportRow): ReportFigures {
  return {
    reportId: row.report_id,
    url: row.url,
    periodEnd: row.period_end,
    currency: row.currency,
    months: row.months,
    epsCumulative: row.eps_cumulative,
    epsCumulativePrior: row.eps_cumulative_prior,
    revenueCumulative: row.revenue_cumulative,
    revenueCumulativePrior: row.revenue_cumulative_prior,
    profitCumulative: row.profit_cumulative,
    profitCumulativePrior: row.profit_cumulative_prior,
    equity: row.equity,
    navPerShare: row.nav_per_share,
  };
}

// Saves the CSE report list (new reports only; existing rows keep their figures) and queues the newest one for reading.
export async function saveReportList(stockId: number, reports: CseFinancialReport[]): Promise<void> {
  const db = getServiceClient();
  if (reports.length > 0) {
    const rows = reports.map((report) => ({
      report_id: report.reportId,
      stock_id: stockId,
      title: report.title,
      url: report.url,
      period_end: report.periodEnd ?? periodEndFromTitle(report.title),
      uploaded_at: report.uploadedAt,
    }));
    const { error } = await db.from('financial_reports').upsert(rows, { onConflict: 'report_id', ignoreDuplicates: true });
    throwIfWriteFailed(error, 'Saving report list');
  }

  const newest = latestReport((await loadReportsForStock(stockId)).map(asRef));
  if (newest && newest.status === 'listed') await queueReport(newest.report_id);

  const { error } = await db.from('stock_fundamentals').upsert({ stock_id: stockId, reports_checked_at: new Date().toISOString() });
  throwIfWriteFailed(error, 'Saving report check time');
}

export async function queueReport(reportId: number): Promise<void> {
  const db = getServiceClient();
  const { error } = await db.from('financial_reports').update({ status: 'pending', attempts: 0, error: null }).eq('report_id', reportId);
  throwIfWriteFailed(error, 'Queueing report');
}

// After reading a part-year report we also need the year-end report before it (for last-12-months figures).
export async function queueFullYearReportIfNeeded(stockId: number, periodEnd: string | null, months: number | null): Promise<void> {
  if (!periodEnd || !months || months >= 12) return;
  const reports = (await loadReportsForStock(stockId)).map(asRef);
  const fullYear = reportForMonth(reports, previousYearEndMonth(periodEnd, months));
  if (fullYear && fullYear.status === 'listed') await queueReport(fullYear.report_id);
}

// Works out stock_fundamentals from the reports read so far.
export async function recomputeFundamentals(stockId: number): Promise<void> {
  const db = getServiceClient();
  const usable = (await loadReportsForStock(stockId)).filter((row) => READ_STATUSES.includes(row.status)).map(asRef);
  const latest = latestReport(usable);
  if (!latest) return;

  const fullYear = latest.months && latest.months < 12 && latest.period_end
    ? reportForMonth(usable, previousYearEndMonth(latest.period_end, latest.months))
    : null;
  const { data: stats } = await db.from('stock_stats').select('shares_issued').eq('stock_id', stockId).maybeSingle();
  const result = computeFundamentals(asFigures(latest), fullYear ? asFigures(fullYear) : null, toNumberOrNull(stats?.shares_issued));

  const { error } = await db.from('stock_fundamentals').upsert({
    stock_id: stockId,
    period_end: result.periodEnd,
    months: result.months,
    eps_ttm: result.epsTtm,
    eps_basis: result.epsBasis,
    revenue_ttm: result.revenueTtm,
    profit_ttm: result.profitTtm,
    nav_per_share: result.navPerShare,
    roe_pct: result.roePct,
    profit_growth_pct: result.profitGrowthPct,
    revenue_growth_pct: result.revenueGrowthPct,
    currency: result.currency,
    source_report_id: result.sourceReportId,
    source_url: result.sourceUrl,
    updated_at: new Date().toISOString(),
  });
  throwIfWriteFailed(error, 'Saving fundamentals');
}
