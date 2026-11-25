// Real returns: what your return is worth after inflation, and in US dollars. Pure.
// In Sri Lanka a 20% year with 15% inflation and a weaker rupee is far less than it looks.

const DAYS_PER_YEAR = 365;

export interface RealReturns {
  afterInflationPct: number | null;
  inflationPct: number | null; // prices rose this much over the same days
  usdPct: number | null;
  rupeeChangePct: number | null; // + = the rupee weakened (more rupees per dollar)
  fxStartDate: string | null;
}

// Inflation over a number of days at a yearly rate, compounded.
export function inflationOver(yearlyPct: number, days: number): number {
  return (Math.pow(1 + yearlyPct / 100, days / DAYS_PER_YEAR) - 1) * 100;
}

export function afterInflation(nominalPct: number, inflationPct: number): number {
  return ((1 + nominalPct / 100) / (1 + inflationPct / 100) - 1) * 100;
}

// usdLkrStart / usdLkrNow: rupees per US dollar. Your rupees buy fewer dollars when the rupee weakens.
export function inDollars(nominalPct: number, usdLkrStart: number, usdLkrNow: number): number {
  return ((1 + nominalPct / 100) * (usdLkrStart / usdLkrNow) - 1) * 100;
}

// The rate on the start date (or the first one after it when our history starts later), and the latest.
export function fxForPeriod(series: [string, number][], startDate: string): { start: number; now: number; startDate: string } | null {
  if (series.length === 0) return null;
  let start = series.find(([date]) => date >= startDate) ?? null;
  for (const point of series) {
    if (point[0] > startDate) break;
    start = point;
  }
  if (!start) return null;
  return { start: start[1], now: series[series.length - 1][1], startDate: start[0] };
}

export function realReturns(
  nominalPct: number,
  days: number,
  inflationYearlyPct: number | null,
  fx: { start: number; now: number; startDate: string } | null,
): RealReturns {
  const inflationPct = inflationYearlyPct === null ? null : inflationOver(inflationYearlyPct, days);
  return {
    afterInflationPct: inflationPct === null ? null : afterInflation(nominalPct, inflationPct),
    inflationPct,
    usdPct: fx ? inDollars(nominalPct, fx.start, fx.now) : null,
    rupeeChangePct: fx ? (fx.now / fx.start - 1) * 100 : null,
    fxStartDate: fx?.startDate ?? null,
  };
}
