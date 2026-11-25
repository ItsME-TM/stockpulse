// Pure maths for the screener: figures read from reports -> last-12-months values and ratios.

export interface ReportFigures {
  reportId: number;
  url: string;
  periodEnd: string | null;
  currency: string | null;
  months: number | null;
  epsCumulative: number | null;
  epsCumulativePrior: number | null;
  revenueCumulative: number | null;
  revenueCumulativePrior: number | null;
  profitCumulative: number | null;
  profitCumulativePrior: number | null;
  equity: number | null;
  navPerShare: number | null;
}

export type EpsBasis = 'full_year' | 'trailing_12m' | 'annualised';

export interface Fundamentals {
  periodEnd: string | null;
  months: number | null;
  epsTtm: number | null;
  epsBasis: EpsBasis | null;
  revenueTtm: number | null;
  profitTtm: number | null;
  navPerShare: number | null;
  roePct: number | null;
  profitGrowthPct: number | null;
  revenueGrowthPct: number | null;
  currency: string | null;
  sourceReportId: number;
  sourceUrl: string;
}

const FULL_YEAR_MONTHS = 12;

// Last 12 months = last full year + this year so far - the same part of last year.
// Without the full-year report we scale the year so far up to 12 months ("annualised", less accurate for seasonal businesses).
function trailing(current: number | null, prior: number | null, fullYear: number | null, months: number): { value: number | null; basis: EpsBasis } {
  if (current === null) return { value: null, basis: 'annualised' };
  if (months === FULL_YEAR_MONTHS) return { value: current, basis: 'full_year' };
  if (fullYear !== null && prior !== null) return { value: fullYear + current - prior, basis: 'trailing_12m' };
  return { value: (current * FULL_YEAR_MONTHS) / months, basis: 'annualised' };
}

export function growthPct(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null || prior === 0) return null;
  return ((current - prior) / Math.abs(prior)) * 100;
}

// latest: the newest interim report. fullYear: the year-end report before it (12 months), or null.
export function computeFundamentals(latest: ReportFigures, fullYear: ReportFigures | null, sharesIssued: number | null): Fundamentals {
  const months = latest.months && latest.months > 0 ? latest.months : null;
  const usableFullYear = fullYear && fullYear.months === FULL_YEAR_MONTHS ? fullYear : null;

  let eps: { value: number | null; basis: EpsBasis | null } = { value: null, basis: null };
  let profit: number | null = null;
  let revenue: number | null = null;
  if (months) {
    eps = trailing(latest.epsCumulative, latest.epsCumulativePrior, usableFullYear?.epsCumulative ?? null, months);
    profit = trailing(latest.profitCumulative, latest.profitCumulativePrior, usableFullYear?.profitCumulative ?? null, months).value;
    revenue = trailing(latest.revenueCumulative, latest.revenueCumulativePrior, usableFullYear?.revenueCumulative ?? null, months).value;
  }

  // Some reports leave out a per-share figure; work it out from the totals when we know the share count.
  if (eps.value === null && profit !== null && sharesIssued) eps = { value: profit / sharesIssued, basis: months === FULL_YEAR_MONTHS ? 'full_year' : 'annualised' };
  const navPerShare = latest.navPerShare ?? (latest.equity !== null && sharesIssued ? latest.equity / sharesIssued : null);
  const roePct = profit !== null && latest.equity ? (profit / latest.equity) * 100 : null;

  return {
    periodEnd: latest.periodEnd,
    months,
    epsTtm: eps.value,
    epsBasis: eps.basis,
    revenueTtm: revenue,
    profitTtm: profit,
    navPerShare,
    roePct,
    profitGrowthPct: growthPct(latest.profitCumulative, latest.profitCumulativePrior),
    revenueGrowthPct: growthPct(latest.revenueCumulative, latest.revenueCumulativePrior),
    currency: latest.currency,
    sourceReportId: latest.reportId,
    sourceUrl: latest.url,
  };
}

export interface Ratios {
  pe: number | null; // null when there are no earnings (a loss): P/E means nothing then
  pbv: number | null;
  earningsYieldPct: number | null;
}

// Ratios use today's price, so they are worked out when the page loads, not stored.
export function ratios(price: number | null, epsTtm: number | null, navPerShare: number | null, currency: string | null): Ratios {
  const empty = { pe: null, pbv: null, earningsYieldPct: null };
  if (!price || price <= 0) return empty;
  if (currency && currency.toUpperCase() !== 'LKR') return empty; // a few companies report in US dollars
  return {
    pe: epsTtm !== null && epsTtm > 0 ? price / epsTtm : null,
    pbv: navPerShare !== null && navPerShare > 0 ? price / navPerShare : null,
    earningsYieldPct: epsTtm !== null ? (epsTtm / price) * 100 : null,
  };
}

const STALE_AFTER_DAYS = 200; // a quarter plus the 45-day filing window plus slack

export function isStale(periodEnd: string | null, today: string): boolean {
  if (!periodEnd) return true;
  const ageDays = (new Date(today + 'T00:00:00Z').getTime() - new Date(periodEnd + 'T00:00:00Z').getTime()) / 86_400_000;
  return ageDays > STALE_AFTER_DAYS;
}
