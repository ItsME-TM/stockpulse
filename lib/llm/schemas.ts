// Zod shapes the LLM replies must match; anything else is rejected instead of saved.
import { z } from 'zod';

export const articleSummarySchema = z.object({
  article_id: z.string(),
  summary: z.string().min(1),
  scope: z.enum(['market', 'company', 'sector', 'irrelevant']),
  stocks: z.array(z.string()).default([]),
  sentiment: z.number().min(-1).max(1),
  impact: z.enum(['low', 'medium', 'high']),
  horizon: z.enum(['short', 'medium', 'long']),
  key_points: z.array(z.string()).default([]),
  // Sri Lankan macro factors the article reports (keys from lib/macro/factors.ts); unknown keys are dropped later.
  factors: z.array(z.object({ key: z.string(), direction: z.enum(['up', 'down']) })).default([]),
});
// json_object mode needs an object at the top level, so lists come back as { results: [...] }.
export const articleSummaryBatchSchema = z.object({ results: z.array(articleSummarySchema) });
export type ArticleSummary = z.infer<typeof articleSummarySchema>;

export const stockAnalysisSchema = z.object({
  symbol: z.string(),
  signal: z.enum(['STRONG_BUY', 'BUY', 'HOLD', 'SELL', 'STRONG_SELL']),
  confidence: z.number().min(0).max(1),
  score_adjustment: z.number().min(-15).max(15),
  news_summary: z.string(),
  outlook: z.string(),
  bull_points: z.array(z.string()).default([]),
  bear_points: z.array(z.string()).default([]),
  risks: z.array(z.string()).default([]),
  action_for_holder: z.string(),
  action_for_new_buyer: z.string(),
  support: z.number().nullable().default(null),
  resistance: z.number().nullable().default(null),
});
export const stockAnalysisBatchSchema = z.object({ results: z.array(stockAnalysisSchema) });
export type StockAnalysisOutput = z.infer<typeof stockAnalysisSchema>;

export const marketBriefSchema = z.object({
  headline: z.string(),
  summary: z.string(),
  mood: z.enum(['bullish', 'neutral', 'bearish']),
  drivers: z.array(z.object({ factor: z.string(), effect: z.enum(['+', '-', '0']) })).default([]),
  sectors_to_watch: z.array(z.string()).default([]),
});
export type MarketBriefOutput = z.infer<typeof marketBriefSchema>;

// Numbers from financial statements: "1,234", "(56.7)" (= negative), "-" or "" (= none) or real numbers.
export function parseStatementNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-' || trimmed === '–') return null;
  const negative = /^\(.*\)$/.test(trimmed) || trimmed.startsWith('-');
  const digits = trimmed.replace(/[(),\s]|Rs\.?|LKR/gi, '').replace(/^-/, '');
  const parsed = Number(digits);
  if (!Number.isFinite(parsed) || digits === '') return null;
  return negative ? -parsed : parsed;
}

const statementNumber = z.preprocess(parseStatementNumber, z.number().nullable()).default(null);

export const financialReportSchema = z.object({
  currency: z.string().nullable().default('LKR'),
  amounts_unit: z.enum(['units', 'thousands', 'millions']).catch('thousands'),
  months: z.preprocess(parseStatementNumber, z.number().int().min(3).max(12).nullable()).default(null),
  eps_cumulative: statementNumber,
  eps_cumulative_prior: statementNumber,
  revenue_cumulative: statementNumber,
  revenue_cumulative_prior: statementNumber,
  profit_cumulative: statementNumber,
  profit_cumulative_prior: statementNumber,
  equity_attributable: statementNumber,
  nav_per_share: statementNumber,
  // Balance sheet and cash flow (extract_version 2), for the quality scores. Missing in older replies -> null.
  total_assets: statementNumber,
  total_assets_prior: statementNumber,
  current_assets: statementNumber,
  current_assets_prior: statementNumber,
  current_liabilities: statementNumber,
  current_liabilities_prior: statementNumber,
  total_liabilities: statementNumber,
  long_term_borrowings: statementNumber,
  long_term_borrowings_prior: statementNumber,
  trade_receivables: statementNumber,
  trade_receivables_prior: statementNumber,
  retained_earnings: statementNumber,
  operating_profit_cumulative: statementNumber,
  gross_profit_cumulative: statementNumber,
  gross_profit_cumulative_prior: statementNumber,
  operating_cash_flow_cumulative: statementNumber,
  operating_cash_flow_cumulative_prior: statementNumber,
});
export type FinancialReportOutput = z.infer<typeof financialReportSchema>;
