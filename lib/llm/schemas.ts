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
