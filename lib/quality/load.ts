// Reads what the quality checks need for some stocks: the newest report read from a PDF, TradingView ratios and the sector.
import { SupabaseClient } from '@supabase/supabase-js';
import { READ_STATUSES } from '@/lib/fundamentals/store';
import { qualityReport, QualityReport, RatioFigures, ReportFigures } from './scores';

const REPORTS_PER_STOCK = 6; // enough rows to always include each stock's newest read report

const REPORT_COLUMNS = [
  'stock_id',
  'period_end',
  'months',
  'revenue_cumulative',
  'revenue_cumulative_prior',
  'profit_cumulative',
  'profit_cumulative_prior',
  'eps_cumulative',
  'eps_cumulative_prior',
  'equity',
  'total_assets',
  'total_assets_prior',
  'current_assets',
  'current_assets_prior',
  'current_liabilities',
  'current_liabilities_prior',
  'total_liabilities',
  'long_term_borrowings',
  'long_term_borrowings_prior',
  'trade_receivables',
  'trade_receivables_prior',
  'retained_earnings',
  'operating_profit_cumulative',
  'gross_profit_cumulative',
  'gross_profit_cumulative_prior',
  'operating_cash_flow_cumulative',
  'operating_cash_flow_cumulative_prior',
].join(', ');

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toFigures(row: any): ReportFigures | null {
  const months = numberOrNull(row.months);
  if (!row.period_end || !months) return null;
  return {
    periodEnd: row.period_end,
    months,
    revenue: numberOrNull(row.revenue_cumulative),
    revenuePrior: numberOrNull(row.revenue_cumulative_prior),
    profit: numberOrNull(row.profit_cumulative),
    profitPrior: numberOrNull(row.profit_cumulative_prior),
    eps: numberOrNull(row.eps_cumulative),
    epsPrior: numberOrNull(row.eps_cumulative_prior),
    equity: numberOrNull(row.equity),
    totalAssets: numberOrNull(row.total_assets),
    totalAssetsPrior: numberOrNull(row.total_assets_prior),
    currentAssets: numberOrNull(row.current_assets),
    currentAssetsPrior: numberOrNull(row.current_assets_prior),
    currentLiabilities: numberOrNull(row.current_liabilities),
    currentLiabilitiesPrior: numberOrNull(row.current_liabilities_prior),
    totalLiabilities: numberOrNull(row.total_liabilities),
    longTermBorrowings: numberOrNull(row.long_term_borrowings),
    longTermBorrowingsPrior: numberOrNull(row.long_term_borrowings_prior),
    receivables: numberOrNull(row.trade_receivables),
    receivablesPrior: numberOrNull(row.trade_receivables_prior),
    retainedEarnings: numberOrNull(row.retained_earnings),
    operatingProfit: numberOrNull(row.operating_profit_cumulative),
    grossProfit: numberOrNull(row.gross_profit_cumulative),
    grossProfitPrior: numberOrNull(row.gross_profit_cumulative_prior),
    operatingCashFlow: numberOrNull(row.operating_cash_flow_cumulative),
    operatingCashFlowPrior: numberOrNull(row.operating_cash_flow_cumulative_prior),
  };
}

export async function loadQuality(client: SupabaseClient, stockIds: number[]): Promise<Map<number, QualityReport>> {
  const reports = new Map<number, QualityReport>();
  if (stockIds.length === 0) return reports;

  const [{ data: reportRows }, { data: ratioRows }, { data: stockRows }] = await Promise.all([
    client
      .from('financial_reports')
      .select(REPORT_COLUMNS)
      .in('stock_id', stockIds)
      .in('status', READ_STATUSES)
      .order('period_end', { ascending: false })
      .limit(stockIds.length * REPORTS_PER_STOCK),
    client.from('stock_ratios').select('stock_id, debt_to_equity, roe_pct, profit_growth_pct').in('stock_id', stockIds),
    client.from('stocks').select('id, sector').in('id', stockIds),
  ]);

  const newestFigures = new Map<number, ReportFigures>();
  for (const row of (reportRows ?? []) as any[]) {
    const stockId = Number(row.stock_id);
    if (newestFigures.has(stockId)) continue;
    const figures = toFigures(row);
    if (figures) newestFigures.set(stockId, figures);
  }
  const ratios = new Map<number, RatioFigures>();
  for (const row of ratioRows ?? []) {
    ratios.set(Number(row.stock_id), {
      debtToEquity: numberOrNull(row.debt_to_equity),
      roePct: numberOrNull(row.roe_pct),
      profitGrowthPct: numberOrNull(row.profit_growth_pct),
    });
  }
  const sectors = new Map<number, string | null>((stockRows ?? []).map((row) => [Number(row.id), row.sector ?? null]));

  for (const stockId of stockIds) {
    reports.set(stockId, qualityReport(newestFigures.get(stockId) ?? null, ratios.get(stockId) ?? null, sectors.get(stockId) ?? null));
  }
  return reports;
}
