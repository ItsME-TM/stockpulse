// Tests for the quality checks: Piotroski F-score, Altman Z'' and the red flags, on made-up report figures.
import { describe, expect, it } from 'vitest';
import { altmanZ, isFinancialSector, piotroski, qualityReport, qualitySummary, ReportFigures } from '@/lib/quality/scores';
import { formatQuality, formatQualityList } from '@/lib/telegram/format';
import { toPlainText } from '@/lib/telegram/layout';

const M = 1_000_000;

// A healthy, growing company: every test passes.
function healthy(overrides: Partial<ReportFigures> = {}): ReportFigures {
  return {
    periodEnd: '2026-09-30',
    months: 6,
    revenue: 1200 * M,
    revenuePrior: 1000 * M,
    profit: 120 * M,
    profitPrior: 90 * M,
    eps: 1.2,
    epsPrior: 0.9,
    equity: 900 * M,
    totalAssets: 1500 * M,
    totalAssetsPrior: 1450 * M,
    currentAssets: 700 * M,
    currentAssetsPrior: 600 * M,
    currentLiabilities: 350 * M,
    currentLiabilitiesPrior: 340 * M,
    totalLiabilities: 600 * M,
    longTermBorrowings: 100 * M,
    longTermBorrowingsPrior: 120 * M,
    receivables: 210 * M,
    receivablesPrior: 200 * M,
    retainedEarnings: 500 * M,
    operatingProfit: 170 * M,
    grossProfit: 420 * M,
    grossProfitPrior: 330 * M,
    operatingCashFlow: 150 * M,
    operatingCashFlowPrior: 100 * M,
    ...overrides,
  };
}

const NO_FIGURES: Partial<ReportFigures> = {
  totalAssets: null,
  totalAssetsPrior: null,
  currentAssets: null,
  currentAssetsPrior: null,
  currentLiabilities: null,
  currentLiabilitiesPrior: null,
  totalLiabilities: null,
  longTermBorrowings: null,
  longTermBorrowingsPrior: null,
  receivables: null,
  receivablesPrior: null,
  retainedEarnings: null,
  operatingProfit: null,
  grossProfit: null,
  grossProfitPrior: null,
  operatingCashFlow: null,
  operatingCashFlowPrior: null,
};

describe('piotroski', () => {
  it('passes all nine tests for a healthy, growing company', () => {
    const score = piotroski(healthy());
    expect(score.known).toBe(9);
    expect(score.passed).toBe(9);
    expect(score.verdict).toBe('strong');
  });

  it('notices new shares from profit / EPS', () => {
    // profit up 33% but EPS flat: about a third more shares
    const score = piotroski(healthy({ eps: 0.9 }));
    expect(score.tests.find((test) => test.label === 'No new shares issued')?.passed).toBe(false);
  });

  it('says "not enough data" when the report only has the old figures', () => {
    const score = piotroski(healthy(NO_FIGURES));
    expect(score.known).toBeLessThan(6);
    expect(score.verdict).toBe('not_enough_data');
  });

  it('scores a weakening company low', () => {
    const score = piotroski(
      healthy({ profit: -20 * M, operatingCashFlow: -30 * M, revenue: 800 * M, grossProfit: 200 * M, longTermBorrowings: 300 * M, currentAssets: 300 * M, eps: -0.3 }),
    );
    expect(score.verdict).toBe('weak');
  });
});

describe('altmanZ', () => {
  it('puts a healthy company in the safe zone', () => {
    expect(altmanZ(healthy())?.zone).toBe('safe');
  });

  it('puts a loss-making, indebted company in the distress zone', () => {
    const result = altmanZ(healthy({ currentAssets: 200 * M, currentLiabilities: 500 * M, retainedEarnings: -300 * M, operatingProfit: -60 * M, equity: 100 * M, totalLiabilities: 1400 * M }));
    expect(result?.zone).toBe('distress');
  });

  it('needs every figure', () => {
    expect(altmanZ(healthy({ retainedEarnings: null }))).toBeNull();
  });
});

describe('red flags', () => {
  it('flags a profit with no cash behind it', () => {
    const report = qualityReport(healthy({ operatingCashFlow: -40 * M }), null, 'Capital Goods');
    expect(report.flags[0]).toMatchObject({ code: 'profit_without_cash', severity: 'warn' });
  });

  it('flags customers owing much more while sales barely grow', () => {
    const report = qualityReport(healthy({ revenue: 1050 * M, receivables: 320 * M }), null, 'Capital Goods');
    expect(report.flags.map((flag) => flag.code)).toContain('receivables_outpace_sales');
  });

  it('flags borrowing up while profit falls', () => {
    const report = qualityReport(healthy({ longTermBorrowings: 200 * M, profit: 60 * M, eps: 0.6 }), null, 'Capital Goods');
    expect(report.flags.map((flag) => flag.code)).toContain('borrowing_up_profit_down');
  });

  it('skips industrial checks and the Z-score for banks', () => {
    const report = qualityReport(healthy({ currentAssets: 100 * M }), { debtToEquity: 8, roePct: 12, profitGrowthPct: 5 }, 'Banks');
    expect(report.altman).toBeNull();
    expect(report.altmanNote).toContain('banks');
    expect(report.flags.map((flag) => flag.code)).not.toContain('high_debt');
    expect(report.flags.map((flag) => flag.code)).not.toContain('low_current_ratio');
  });

  it('uses TradingView ratios when no report is on file, warnings first', () => {
    const report = qualityReport(null, { debtToEquity: 3.1, roePct: -4, profitGrowthPct: null }, 'Real Estate');
    expect(report.piotroski).toBeNull();
    expect(report.flags.map((flag) => flag.code)).toEqual(['high_debt', 'negative_roe']);
  });

  it('a clean company has no flags', () => {
    expect(qualityReport(healthy(), { debtToEquity: 0.4, roePct: 15, profitGrowthPct: 20 }, 'Food, Beverage & Tobacco').flags).toEqual([]);
  });
});

describe('helpers', () => {
  it('knows the financial sectors', () => {
    expect(isFinancialSector('Banks')).toBe(true);
    expect(isFinancialSector('Diversified Financials')).toBe(true);
    expect(isFinancialSector('Capital Goods')).toBe(false);
    expect(isFinancialSector(null)).toBe(false);
  });

  it('summarises in one line', () => {
    const line = qualitySummary('ABC', qualityReport(healthy({ operatingCashFlow: -40 * M }), null, 'Capital Goods'));
    expect(line).toMatch(/^ABC: F-score \d\/9; Altman Z [\d.]+ \(\w+ zone\); Reported a profit/);
  });
});

describe('Telegram /quality', () => {
  it('lists failed checks and flags for one stock', () => {
    const text = toPlainText(formatQuality('ABC', qualityReport(healthy({ operatingCashFlow: -40 * M }), null, 'Capital Goods')));
    expect(text).toContain('Quality and red flags: ABC');
    expect(text).toContain('✗ Operations bring in cash');
    expect(text).toContain('⚠️ Reported a profit');
  });

  it('puts holdings with red flags first', () => {
    const clean = { symbol: 'GOOD', report: qualityReport(healthy(), null, 'Capital Goods') };
    const flagged = { symbol: 'BAD', report: qualityReport(healthy({ equity: -5 * M }), null, 'Capital Goods') };
    const lines = toPlainText(formatQualityList([clean, flagged])).split('\n');
    const bad = lines.findIndex((line) => line.includes('BAD'));
    const good = lines.findIndex((line) => line.includes('GOOD'));
    expect(lines[bad]).toMatch(/^⚠️ BAD/);
    expect(bad).toBeLessThan(good);
  });
});
