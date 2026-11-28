// Quality and red-flag checks for one company, from its latest interim report (pure).
// Piotroski F-score (is the business getting stronger?), Altman Z'' (risk of financial distress) and plain warnings.
// Facts about the company's own numbers only; every check says what it compared, so a reader can verify it.

export interface ReportFigures {
  periodEnd: string;
  months: number;
  revenue: number | null;
  revenuePrior: number | null;
  profit: number | null; // attributable to owners, year to date
  profitPrior: number | null;
  eps: number | null;
  epsPrior: number | null;
  equity: number | null;
  totalAssets: number | null;
  totalAssetsPrior: number | null;
  currentAssets: number | null;
  currentAssetsPrior: number | null;
  currentLiabilities: number | null;
  currentLiabilitiesPrior: number | null;
  totalLiabilities: number | null;
  longTermBorrowings: number | null;
  longTermBorrowingsPrior: number | null;
  receivables: number | null;
  receivablesPrior: number | null;
  retainedEarnings: number | null;
  operatingProfit: number | null;
  grossProfit: number | null;
  grossProfitPrior: number | null;
  operatingCashFlow: number | null;
  operatingCashFlowPrior: number | null;
}

// From the TradingView ratios job: used when no report figures are on file.
export interface RatioFigures {
  debtToEquity: number | null;
  roePct: number | null;
  profitGrowthPct: number | null;
}

export interface ScoreTest {
  label: string;
  passed: boolean | null; // null = the report doesn't print what this test needs
  detail: string | null;
}

export type ScoreVerdict = 'strong' | 'average' | 'weak' | 'not_enough_data';

export interface PiotroskiScore {
  passed: number;
  known: number;
  tests: ScoreTest[];
  verdict: ScoreVerdict;
}

export type AltmanZone = 'safe' | 'grey' | 'distress';

export interface AltmanScore {
  z: number;
  zone: AltmanZone;
}

export type FlagSeverity = 'warn' | 'info';

export interface RedFlag {
  code: string;
  severity: FlagSeverity;
  text: string;
}

export interface QualityReport {
  periodEnd: string | null;
  piotroski: PiotroskiScore | null;
  altman: AltmanScore | null;
  altmanNote: string | null; // why there is no Z-score
  flags: RedFlag[];
}

const MIN_KNOWN_TESTS = 6; // fewer checks than this can't give a fair verdict
const STRONG_SHARE = 0.75;
const WEAK_SHARE = 0.35;
const SAFE_Z = 2.6; // Altman Z'' (emerging markets / non-manufacturers) zones
const DISTRESS_Z = 1.1;
const SAME_SHARES_TOLERANCE = 1.02; // implied share count may move 2% from rounding of EPS
const RECEIVABLES_GAP_POINTS = 20; // receivables growing this many % points faster than sales
const RECEIVABLES_MIN_SHARE_OF_SALES = 0.1;
const BORROWING_JUMP = 1.25;
const BIG_REVENUE_DROP_PCT = -20;
const HIGH_DEBT_TO_EQUITY = 2;
const CASH_SHORT_OF_PROFIT = 0.5;
const MONTHS_PER_YEAR = 12;

// Banks, finance companies and insurers have no current assets / gross profit lines, and their balance sheets
// are mostly loans and deposits, so these industrial-company checks don't fit them.
export function isFinancialSector(sector: string | null): boolean {
  if (!sector) return false;
  return /bank|financ|insurance|leasing/i.test(sector);
}

function ratio(top: number | null, bottom: number | null): number | null {
  if (top === null || bottom === null || bottom === 0) return null;
  return top / bottom;
}

function growthPct(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before <= 0) return null;
  return (now / before - 1) * 100;
}

function pct(value: number): string {
  return `${value.toFixed(1)}%`;
}

function rupees(value: number): string {
  const absolute = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (absolute >= 1e9) return `${sign}Rs ${(absolute / 1e9).toFixed(1)}bn`;
  if (absolute >= 1e6) return `${sign}Rs ${(absolute / 1e6).toFixed(1)}m`;
  return `${sign}Rs ${Math.round(absolute).toLocaleString('en-US')}`;
}

function compareTest(label: string, now: number | null, before: number | null, higherIsBetter: boolean, format: (value: number) => string): ScoreTest {
  if (now === null || before === null) return { label, passed: null, detail: null };
  const passed = higherIsBetter ? now > before : now < before;
  return { label, passed, detail: `${format(now)} vs ${format(before)} before` };
}

function sharesImplied(profit: number | null, eps: number | null): number | null {
  if (profit === null || eps === null || eps === 0) return null;
  const shares = profit / eps;
  return shares > 0 ? shares : null;
}

function verdictFor(passed: number, known: number): ScoreVerdict {
  if (known < MIN_KNOWN_TESTS) return 'not_enough_data';
  const share = passed / known;
  if (share >= STRONG_SHARE) return 'strong';
  if (share <= WEAK_SHARE) return 'weak';
  return 'average';
}

// Nine yes/no tests. "Before" is the comparison column the report prints: the same period last year for
// profit, sales and cash flow; the last year end for the balance sheet.
export function piotroski(figures: ReportFigures): PiotroskiScore {
  const tests: ScoreTest[] = [];

  tests.push(
    figures.profit === null
      ? { label: 'Profitable', passed: null, detail: null }
      : { label: 'Profitable', passed: figures.profit > 0, detail: `profit ${rupees(figures.profit)} this year so far` },
  );
  tests.push(
    figures.operatingCashFlow === null
      ? { label: 'Operations bring in cash', passed: null, detail: null }
      : { label: 'Operations bring in cash', passed: figures.operatingCashFlow > 0, detail: `operating cash flow ${rupees(figures.operatingCashFlow)}` },
  );
  tests.push(
    compareTest(
      'Return on assets improving',
      ratio(figures.profit, figures.totalAssets),
      ratio(figures.profitPrior, figures.totalAssetsPrior),
      true,
      (value) => pct(value * 100),
    ),
  );
  if (figures.operatingCashFlow === null || figures.profit === null) {
    tests.push({ label: 'Cash backs up the profit', passed: null, detail: null });
  } else {
    tests.push({
      label: 'Cash backs up the profit',
      passed: figures.operatingCashFlow > figures.profit,
      detail: `cash ${rupees(figures.operatingCashFlow)} vs profit ${rupees(figures.profit)}`,
    });
  }
  tests.push(
    compareTest(
      'Less long-term debt for its size',
      ratio(figures.longTermBorrowings, figures.totalAssets),
      ratio(figures.longTermBorrowingsPrior, figures.totalAssetsPrior),
      false,
      (value) => pct(value * 100),
    ),
  );
  tests.push(
    compareTest(
      'Better able to pay short-term bills',
      ratio(figures.currentAssets, figures.currentLiabilities),
      ratio(figures.currentAssetsPrior, figures.currentLiabilitiesPrior),
      true,
      (value) => value.toFixed(2),
    ),
  );
  const sharesNow = sharesImplied(figures.profit, figures.eps);
  const sharesBefore = sharesImplied(figures.profitPrior, figures.epsPrior);
  if (sharesNow === null || sharesBefore === null) {
    tests.push({ label: 'No new shares issued', passed: null, detail: null });
  } else {
    tests.push({
      label: 'No new shares issued',
      passed: sharesNow <= sharesBefore * SAME_SHARES_TOLERANCE,
      detail: `about ${(sharesNow / 1e6).toFixed(1)}m shares vs ${(sharesBefore / 1e6).toFixed(1)}m (profit ÷ EPS)`,
    });
  }
  tests.push(
    compareTest(
      'Gross margin improving',
      ratio(figures.grossProfit, figures.revenue),
      ratio(figures.grossProfitPrior, figures.revenuePrior),
      true,
      (value) => pct(value * 100),
    ),
  );
  tests.push(
    compareTest(
      'Making more sales from its assets',
      ratio(figures.revenue, figures.totalAssets),
      ratio(figures.revenuePrior, figures.totalAssetsPrior),
      true,
      (value) => value.toFixed(2),
    ),
  );

  const known = tests.filter((test) => test.passed !== null).length;
  const passed = tests.filter((test) => test.passed === true).length;
  return { passed, known, tests, verdict: verdictFor(passed, known) };
}

// Altman Z'' = 6.56 x working capital/assets + 3.26 x retained earnings/assets + 6.72 x EBIT/assets + 1.05 x equity/liabilities.
// The version for non-manufacturers and emerging markets. EBIT is annualised from the months the report covers.
export function altmanZ(figures: ReportFigures): AltmanScore | null {
  const { totalAssets, currentAssets, currentLiabilities, retainedEarnings, operatingProfit, equity } = figures;
  if (totalAssets === null || totalAssets <= 0) return null;
  if (currentAssets === null || currentLiabilities === null || retainedEarnings === null || operatingProfit === null || equity === null) return null;
  const liabilities = figures.totalLiabilities ?? totalAssets - equity;
  if (liabilities <= 0) return null;

  const yearlyOperatingProfit = (operatingProfit * MONTHS_PER_YEAR) / figures.months;
  const z =
    (6.56 * (currentAssets - currentLiabilities)) / totalAssets +
    (3.26 * retainedEarnings) / totalAssets +
    (6.72 * yearlyOperatingProfit) / totalAssets +
    (1.05 * equity) / liabilities;

  let zone: AltmanZone = 'grey';
  if (z > SAFE_Z) zone = 'safe';
  if (z < DISTRESS_Z) zone = 'distress';
  return { z, zone };
}

function reportFlags(figures: ReportFigures, financial: boolean): RedFlag[] {
  const flags: RedFlag[] = [];
  const { profit, operatingCashFlow } = figures;

  if (figures.equity !== null && figures.equity < 0) {
    flags.push({ code: 'negative_equity', severity: 'warn', text: `Owes more than it owns: equity is ${rupees(figures.equity)}.` });
  }
  if (profit !== null && profit > 0 && operatingCashFlow !== null) {
    if (operatingCashFlow < 0) {
      flags.push({
        code: 'profit_without_cash',
        severity: 'warn',
        text: `Reported a profit of ${rupees(profit)}, but its operations used ${rupees(-operatingCashFlow)} of cash this year so far.`,
      });
    } else if (operatingCashFlow < profit * CASH_SHORT_OF_PROFIT) {
      flags.push({
        code: 'cash_short_of_profit',
        severity: 'info',
        text: `Operating cash flow (${rupees(operatingCashFlow)}) is less than half the profit (${rupees(profit)}).`,
      });
    }
  }
  if (profit !== null && profit < 0) {
    const deeper = figures.profitPrior !== null && profit < figures.profitPrior;
    flags.push({ code: 'loss', severity: 'info', text: `Loss of ${rupees(-profit)} this year so far${deeper ? ', bigger than a year ago' : ''}.` });
  }

  const salesGrowth = growthPct(figures.revenue, figures.revenuePrior);
  if (salesGrowth !== null && salesGrowth <= BIG_REVENUE_DROP_PCT) {
    flags.push({ code: 'sales_drop', severity: 'info', text: `Sales down ${pct(-salesGrowth)} on the same period last year.` });
  }

  if (!financial) {
    const receivablesGrowth = growthPct(figures.receivables, figures.receivablesPrior);
    const yearlySales = figures.revenue === null ? null : (figures.revenue * MONTHS_PER_YEAR) / figures.months;
    const receivablesMatter = figures.receivables !== null && yearlySales !== null && yearlySales > 0 && figures.receivables / yearlySales >= RECEIVABLES_MIN_SHARE_OF_SALES;
    if (receivablesGrowth !== null && salesGrowth !== null && receivablesMatter && receivablesGrowth - salesGrowth >= RECEIVABLES_GAP_POINTS) {
      flags.push({
        code: 'receivables_outpace_sales',
        severity: 'warn',
        text: `Money owed by customers up ${pct(receivablesGrowth)} while sales are up ${pct(salesGrowth)}: sales may be booked before cash comes in.`,
      });
    }
    const currentRatio = ratio(figures.currentAssets, figures.currentLiabilities);
    if (currentRatio !== null && currentRatio < 1) {
      flags.push({
        code: 'low_current_ratio',
        severity: 'info',
        text: `Bills due within a year are larger than short-term assets (current ratio ${currentRatio.toFixed(2)}).`,
      });
    }
  }

  const borrowings = figures.longTermBorrowings;
  const borrowingsBefore = figures.longTermBorrowingsPrior;
  const profitFell = profit !== null && figures.profitPrior !== null && profit < figures.profitPrior;
  if (borrowings !== null && borrowingsBefore !== null && borrowingsBefore > 0 && borrowings >= borrowingsBefore * BORROWING_JUMP && profitFell) {
    flags.push({
      code: 'borrowing_up_profit_down',
      severity: 'warn',
      text: `Long-term borrowing up ${pct(((borrowings / borrowingsBefore) - 1) * 100)} since the year end while profit fell.`,
    });
  }
  return flags;
}

function ratioFlags(ratios: RatioFigures, financial: boolean): RedFlag[] {
  const flags: RedFlag[] = [];
  if (!financial && ratios.debtToEquity !== null && ratios.debtToEquity > HIGH_DEBT_TO_EQUITY) {
    flags.push({ code: 'high_debt', severity: 'warn', text: `Debt is ${ratios.debtToEquity.toFixed(1)}x its equity (TradingView).` });
  }
  if (ratios.roePct !== null && ratios.roePct < 0) {
    flags.push({ code: 'negative_roe', severity: 'info', text: `Lost money on its equity over the last 12 months (ROE ${pct(ratios.roePct)}, TradingView).` });
  }
  return flags;
}

// Everything for one stock. Report figures are used when on file; TradingView ratios fill in otherwise.
export function qualityReport(figures: ReportFigures | null, ratios: RatioFigures | null, sector: string | null): QualityReport {
  const financial = isFinancialSector(sector);
  const flags: RedFlag[] = [];
  if (figures) flags.push(...reportFlags(figures, financial));
  if (ratios) {
    const reportCodes = new Set(flags.map((flag) => flag.code));
    for (const flag of ratioFlags(ratios, financial)) {
      // A loss already flagged from the report says the same as a negative ROE.
      if (flag.code === 'negative_roe' && reportCodes.has('loss')) continue;
      flags.push(flag);
    }
  }
  flags.sort((a, b) => Number(a.severity === 'info') - Number(b.severity === 'info'));

  if (!figures) return { periodEnd: null, piotroski: null, altman: null, altmanNote: 'No report figures on file yet.', flags };

  let altman: AltmanScore | null = null;
  let altmanNote: string | null = null;
  if (financial) {
    altmanNote = 'Not used for banks, finance companies and insurers (their balance sheets are mostly loans and deposits).';
  } else {
    altman = altmanZ(figures);
    if (!altman) altmanNote = 'The report does not print every figure the Z-score needs.';
  }
  return { periodEnd: figures.periodEnd, piotroski: piotroski(figures), altman, altmanNote, flags };
}

export const VERDICT_LABELS: Record<ScoreVerdict, string> = {
  strong: 'Strong',
  average: 'Mixed',
  weak: 'Weak',
  not_enough_data: 'Not enough data',
};

export const ZONE_LABELS: Record<AltmanZone, string> = {
  safe: 'Safe zone',
  grey: 'Grey zone',
  distress: 'Distress zone',
};

// One line for Telegram and the Risk page.
export function qualitySummary(symbol: string, report: QualityReport): string | null {
  const warnings = report.flags.filter((flag) => flag.severity === 'warn');
  const parts: string[] = [];
  if (report.piotroski && report.piotroski.verdict !== 'not_enough_data') parts.push(`F-score ${report.piotroski.passed}/${report.piotroski.known}`);
  if (report.altman) parts.push(`Altman Z ${report.altman.z.toFixed(1)} (${ZONE_LABELS[report.altman.zone].toLowerCase()})`);
  if (warnings.length > 0) parts.push(warnings[0].text);
  if (parts.length === 0) return null;
  return `${symbol}: ${parts.join('; ')}`;
}
