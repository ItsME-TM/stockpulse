// Tests: report periods, company numbers, ratios, PDF statement reading, CSE parsers and the screener.
import { describe, expect, it } from 'vitest';
import { computeFundamentals, isStale, ratios, ReportFigures } from '@/lib/fundamentals/compute';
import { isPartialReport, latestReport, periodEndFromTitle, previousYearEndMonth, reportForMonth } from '@/lib/fundamentals/reports';
import { buildScreenerRow, filterRows, parseFilters, ScreenerRow, sortRows } from '@/lib/fundamentals/screener';
import { explainKeyNumbers, sectorAverages } from '@/lib/fundamentals/explain';
import { financialReportSchema, parseStatementNumber } from '@/lib/llm/schemas';
import { itemsToLines, pickStatementPages } from '@/lib/pdf/text';
import { companyStatsFromReply, financialReportsFromReply } from '@/lib/sources/cse';
import { ratiosFromScanReply } from '@/lib/sources/tradingview';

const TODAY = '2026-11-24';

function figures(overrides: Partial<ReportFigures> = {}): ReportFigures {
  return {
    reportId: 1,
    url: 'https://cdn.cse.lk/x.pdf',
    periodEnd: '2026-09-30',
    currency: 'LKR',
    months: 6,
    epsCumulative: 0.3,
    epsCumulativePrior: 0.05,
    revenueCumulative: 283_736_159_000,
    revenueCumulativePrior: 258_908_422_000,
    profitCumulative: 5_232_529_000,
    profitCumulativePrior: 849_111_000,
    equity: 418_629_778_000,
    navPerShare: 23.6,
    ...overrides,
  };
}

describe('report periods', () => {
  it('reads the period end from many title styles', () => {
    expect(periodEndFromTitle('Interim Financial Statements for the Quarter ended 30th September 2026')).toBe('2026-09-30');
    expect(periodEndFromTitle('Interim Financial Statements for the six months ended June 30,2025')).toBe('2025-06-30');
    expect(periodEndFromTitle('Quarterly Financial Report as of 30-06-2025')).toBe('2025-06-30');
    expect(periodEndFromTitle('Interim Financials for the quarter ended 30/06/2025')).toBe('2025-06-30');
    expect(periodEndFromTitle('Press release')).toBeNull();
  });

  it('skips errata and prefers the newest upload for the same period', () => {
    const reports = [
      { reportId: 1, title: 'Interim statements Sep 2026', periodEnd: '2026-09-30', uploadedAt: '2026-11-01T00:00:00Z' },
      { reportId: 2, title: 'Revised interim statements Sep 2026', periodEnd: '2026-09-30', uploadedAt: '2026-11-10T00:00:00Z' },
      { reportId: 3, title: 'Errata to the Interim Financial Statements', periodEnd: '2026-09-30', uploadedAt: '2026-11-20T00:00:00Z' },
      { reportId: 4, title: 'Interim statements Jun 2026', periodEnd: '2026-06-30', uploadedAt: '2026-08-01T00:00:00Z' },
    ];
    expect(isPartialReport(reports[2].title)).toBe(true);
    expect(latestReport(reports)?.reportId).toBe(2);
  });

  it('finds the year-end report before a part-year report', () => {
    expect(previousYearEndMonth('2026-09-30', 6)).toBe('2026-03');
    expect(previousYearEndMonth('2026-06-30', 6)).toBe('2025-12');
    const reports = [{ reportId: 9, title: 'Q4', periodEnd: '2026-03-31', uploadedAt: null }];
    expect(reportForMonth(reports, '2026-03')?.reportId).toBe(9);
  });
});

describe('computeFundamentals', () => {
  it('builds last-12-months EPS from the full year and this year so far', () => {
    const fullYear = figures({ reportId: 2, periodEnd: '2026-03-31', months: 12, epsCumulative: 1.0 });
    const result = computeFundamentals(figures(), fullYear, 17_741_405_405);
    expect(result.epsBasis).toBe('trailing_12m');
    expect(result.epsTtm).toBeCloseTo(1.25); // 1.00 + 0.30 - 0.05
    expect(result.navPerShare).toBe(23.6);
    expect(result.profitGrowthPct).toBeGreaterThan(500);
  });

  it('scales part-year figures up when the full-year report is missing', () => {
    const result = computeFundamentals(figures(), null, null);
    expect(result.epsBasis).toBe('annualised');
    expect(result.epsTtm).toBeCloseTo(0.6);
  });

  it('uses a year-end report as is, and works out per-share figures from totals', () => {
    const result = computeFundamentals(figures({ months: 12, epsCumulative: null, navPerShare: null }), null, 1_000_000_000);
    expect(result.epsBasis).toBe('full_year');
    expect(result.epsTtm).toBeCloseTo(5.232529);
    expect(result.navPerShare).toBeCloseTo(418.629778);
  });
});

describe('ratios', () => {
  it('works out P/E and P/BV', () => {
    const result = ratios(18.4, 1.25, 23.6, 'LKR');
    expect(result.pe).toBeCloseTo(14.72);
    expect(result.pbv).toBeCloseTo(0.78, 2);
  });

  it('has no P/E for a loss, and none at all for US dollar reports', () => {
    expect(ratios(10, -2, 5, 'LKR').pe).toBeNull();
    expect(ratios(10, 2, 5, 'USD').pe).toBeNull();
  });

  it('flags old reports as stale', () => {
    expect(isStale('2026-09-30', TODAY)).toBe(false);
    expect(isStale('2020-09-30', TODAY)).toBe(true);
  });
});

describe('statement numbers', () => {
  it('parses printed numbers', () => {
    expect(parseStatementNumber('5,232,529')).toBe(5232529);
    expect(parseStatementNumber('(0.10)')).toBe(-0.1);
    expect(parseStatementNumber('-1.5')).toBe(-1.5);
    expect(parseStatementNumber('-')).toBeNull();
    expect(parseStatementNumber('Rs. 23.60')).toBe(23.6);
  });

  it('accepts a messy model reply', () => {
    const parsed = financialReportSchema.parse({ currency: 'LKR', amounts_unit: "Rs '000", months: '6', eps_cumulative: '0.30', nav_per_share: 23.6 });
    expect(parsed.amounts_unit).toBe('thousands');
    expect(parsed.months).toBe(6);
    expect(parsed.eps_cumulative).toBe(0.3);
    expect(parsed.profit_cumulative).toBeNull();
  });
});

describe('PDF text', () => {
  it('rebuilds table rows from positioned text', () => {
    const lines = itemsToLines([
      { x: 200, y: 700, text: '23.60' },
      { x: 10, y: 701, text: 'Net assets per share' },
      { x: 10, y: 750, text: 'Statement of financial position' },
    ]);
    expect(lines).toEqual(['Statement of financial position', 'Net assets per share  23.60']);
  });

  it('picks the income statement and balance sheet pages', () => {
    const pages = ['Chairman message', 'Revenue 100\nEarnings per share 1.2', 'Notes', 'Total equity 500\nNet assets per share 23.6'];
    const picked = pickStatementPages(pages);
    expect(picked).toHaveLength(2);
    expect(picked[0]).toContain('page 2');
    expect(picked[1]).toContain('page 4');
  });

  it('also picks the cash flow page, but only alongside the statements', () => {
    const cashFlow = ['Net cash generated from operating activities 120', 'Cash and cash equivalents at end 300'].join('\n');
    const income = ['Revenue 100', 'Earnings per share 1.2'].join('\n');
    const balance = ['Total equity 500', 'Net assets per share 23.6'].join('\n');
    const pages = [income, balance, cashFlow];
    expect(pickStatementPages(pages)).toHaveLength(3);
    expect(pickStatementPages(['Chairman message', cashFlow])).toHaveLength(0);
  });
});

describe('CSE parsers', () => {
  it('reads company stats', () => {
    const stats = companyStatsFromReply({
      reqSymbolBetaInfo: { triASIBetaValue: 1.003, betaValueSPSL: 1.13 },
      reqSymbolInfo: { quantityIssued: 17741405405, lastTradedPrice: 18.4, p12HiPrice: 23.4, p12LowPrice: 17.5, marketCap: 3.26e11, isin: 'LK0092N00003' },
    });
    expect(stats?.sharesIssued).toBe(17741405405);
    expect(stats?.high52w).toBe(23.4);
    expect(stats?.betaAspi).toBeCloseTo(1.003);
  });

  it('reads the interim report list with Colombo-time period ends', () => {
    const reports = financialReportsFromReply({
      infoQuarterlyData: [{ id: 53342, path: 'cmt/upload_report_file/508_1.pdf', manualDate: 1790706600000, uploadedDate: 1793696900421, fileText: 'Interim Financial Statements for the Quarter ended 30th September 2026' }],
    });
    expect(reports[0].periodEnd).toBe('2026-09-30');
    expect(reports[0].url).toBe('https://cdn.cse.lk/cmt/upload_report_file/508_1.pdf');
  });
});

const BASE_SOURCE = {
  id: 1,
  symbol: 'AAA.N0000',
  name: 'Alpha PLC',
  sector: 'Banks',
  board: 'Main Board',
  stats: { last_price: 10, market_cap: 50e9, high_52w: 20 },
  fundamentals: { eps_ttm: 2, nav_per_share: 20, roe_pct: 18, period_end: '2026-09-30', currency: 'LKR' },
  ratios: null,
};

function row(overrides: Partial<ScreenerRow>): ScreenerRow {
  return { ...buildScreenerRow(BASE_SOURCE, TODAY), ...overrides };
}

describe('screener', () => {
  const base = row({});

  it('builds ratios and the distance from the 52-week high', () => {
    expect(base.pe).toBe(5);
    expect(base.pbv).toBe(0.5);
    expect(base.fromHighPct).toBe(-50);
  });

  it('filters by search, size, P/E and profitability', () => {
    const loss = row({ id: 2, symbol: 'BBB.N0000', name: 'Beta PLC', epsTtm: -1, pe: null, marketCap: 500e6 });
    const rows = [base, loss];
    expect(filterRows(rows, parseFilters({ q: 'beta' }))).toEqual([loss]);
    expect(filterRows(rows, parseFilters({ size: 'micro' }))).toEqual([loss]);
    expect(filterRows(rows, parseFilters({ maxPe: '8' }))).toEqual([base]);
    expect(filterRows(rows, parseFilters({ profitable: '1' }))).toEqual([base]);
  });

  it('sorts with missing values last in both directions', () => {
    const noPe = row({ id: 3, symbol: 'CCC.N0000', pe: null });
    const dear = row({ id: 4, symbol: 'DDD.N0000', pe: 30 });
    expect(sortRows([noPe, dear, base], 'pe', 'asc').map((entry) => entry.symbol)).toEqual(['AAA.N0000', 'DDD.N0000', 'CCC.N0000']);
    expect(sortRows([noPe, base, dear], 'pe', 'desc').map((entry) => entry.symbol)).toEqual(['DDD.N0000', 'AAA.N0000', 'CCC.N0000']);
  });

  it('ignores unknown sort keys', () => {
    expect(parseFilters({ sort: 'drop table' }).sort).toBe('marketCap');
  });

  it('explains the numbers against sector medians', () => {
    const peers = [base, row({ id: 5, pe: 12 }), row({ id: 6, pe: 15 }), row({ id: 7, pe: 10 })];
    const averages = sectorAverages(peers, 'Banks');
    expect(averages.medianPe).toBe(11);
    const lines = explainKeyNumbers(base, averages);
    expect(lines[0]).toContain('cheaper than its peers');
    expect(lines.some((line) => line.includes('less than the company'))).toBe(true);
  });
});

describe('TradingView ratios', () => {
  const jkhValues = [18.5, -0.54, 2267227, 2774320, 326441868232, 18.18, 0.789, 0.62, 1.0178, 23.596, 1.63, 0.1, 4.4, 1.97, 3.26, 0.67, 553678430000, 18022983000, 28.9, 217.5, 23.4, 17.5, 0.886, 'LKR'];

  it('reads the scan reply into named fields', () => {
    const [jkh] = ratiosFromScanReply({ totalCount: 1, data: [{ s: 'CSELK:JKH.N0000', d: jkhValues }, { s: 'NASDAQ:AAPL', d: [] }] });
    expect(jkh.symbol).toBe('JKH.N0000');
    expect(jkh.price).toBe(18.5);
    expect(jkh.pe).toBeCloseTo(18.18);
    expect(jkh.book_value_per_share).toBeCloseTo(23.596);
    expect(jkh.dividend_yield_pct).toBeCloseTo(1.63);
    expect(jkh.beta_1y).toBeCloseTo(0.886);
    expect(jkh.currency).toBe('LKR');
    expect(ratiosFromScanReply({ error: 'bad request' })).toEqual([]);
  });

  const tradingView = { pe: 9, pbv: 1.2, eps_ttm: 1.5, book_value_per_share: 12, roe_pct: 11, dividend_yield_pct: 6, currency: 'LKR', updated_at: '2026-11-24T10:00:00Z' };

  it('prefers fresh TradingView figures over the report', () => {
    const result = buildScreenerRow({ ...BASE_SOURCE, ratios: tradingView }, TODAY);
    expect(result.figuresSource).toBe('tradingview');
    expect(result.pe).toBe(9);
    expect(result.navPerShare).toBe(12);
    expect(result.dividendYieldPct).toBe(6);
    expect(result.figuresUpdated).toBe('2026-11-24');
  });

  it('falls back to the report when TradingView figures are old', () => {
    const result = buildScreenerRow({ ...BASE_SOURCE, ratios: { ...tradingView, updated_at: '2026-10-01T10:00:00Z' } }, TODAY);
    expect(result.figuresSource).toBe('report');
    expect(result.pe).toBe(5);
    expect(result.dividendYieldPct).toBeNull();
  });

  it('hides EPS and book value reported in another currency', () => {
    const result = buildScreenerRow({ ...BASE_SOURCE, ratios: { ...tradingView, currency: 'USD' } }, TODAY);
    expect(result.pe).toBe(9);
    expect(result.epsTtm).toBeNull();
    expect(result.navPerShare).toBeNull();
  });

  it('drops P/BV when the book value is negative', () => {
    const result = buildScreenerRow({ ...BASE_SOURCE, ratios: { ...tradingView, pbv: -14.7, book_value_per_share: -12.9 } }, TODAY);
    expect(result.pbv).toBeNull();
    expect(explainKeyNumbers(result, sectorAverages([result], 'Banks')).some((line) => line.includes('negative'))).toBe(true);
  });

  it('hides securities TradingView does not list unless asked', () => {
    const covered = buildScreenerRow({ ...BASE_SOURCE, ratios: tradingView }, TODAY);
    const preference = buildScreenerRow({ ...BASE_SOURCE, id: 9, symbol: 'AAA.P0000' }, TODAY);
    expect(filterRows([covered, preference], parseFilters({}))).toEqual([covered]);
    expect(filterRows([covered, preference], parseFilters({ all: '1' }))).toHaveLength(2);
    expect(filterRows([preference], parseFilters({}))).toEqual([preference]); // no TradingView data at all: hide nothing
  });

  it('shows only my portfolio, including stocks hidden by default', () => {
    const covered = buildScreenerRow({ ...BASE_SOURCE, ratios: tradingView }, TODAY);
    const myPreference = buildScreenerRow({ ...BASE_SOURCE, id: 9, symbol: 'AAA.P0000' }, TODAY);
    const other = buildScreenerRow({ ...BASE_SOURCE, id: 10, ratios: tradingView }, TODAY);
    expect(filterRows([covered, myPreference, other], parseFilters({ mine: '1' }), new Set([1, 9]))).toEqual([covered, myPreference]);
  });

  it('filters by minimum dividend yield', () => {
    const payer = buildScreenerRow({ ...BASE_SOURCE, id: 8, ratios: tradingView }, TODAY);
    const nonPayer = buildScreenerRow(BASE_SOURCE, TODAY);
    expect(filterRows([payer, nonPayer], parseFilters({ minDy: '5' }))).toEqual([payer]);
  });
});
