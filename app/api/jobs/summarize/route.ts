// Job: the LLM summarises new articles (summary, sentiment, impact) -> article_summaries.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { getTrackedStocks } from '@/lib/db/tracked';
import { BudgetExhaustedError, askJsonRace } from '@/lib/llm/openrouter';
import { Deadline, OutOfTimeError } from '@/lib/jobs/deadline';
import { AI_JOB_TIME_MS, paceRace, RACE_CALL_LIMIT_MS, RACE_MODELS } from '@/lib/jobs/ai-pace';
import { SUMMARIZER_SYSTEM } from '@/lib/llm/prompts/prompts';
import { ArticleSummary, articleSummaryBatchSchema } from '@/lib/llm/schemas';
import { getFactor } from '@/lib/macro/factors';
import { todaySLT } from '@/lib/dates';

export const maxDuration = 300; // the most Vercel's free plan allows; at 60 s free models left articles waiting (2026-12-15/16)

// Smaller batches = shorter replies = each call finishes well inside a model's time.
const ARTICLES_PER_CALL = 5;
const MAX_BATCHES_PER_RUN = 20;
const MIN_TIME_FOR_BATCH_MS = 20_000;
const BODY_CHARS_FOR_LLM = 1500;
const LLM_STOCK_RELEVANCE = 0.7;

// The summarizer also tags macro factors (fuel price up, rate hike ...). Save each one as a market event,
// at most one per factor, direction and day (the first article wins).
async function saveMacroEvents(result: ArticleSummary, title: string, publishedAt: string | null): Promise<void> {
  const rows = result.factors
    .filter((factor) => getFactor(factor.key))
    .map((factor) => ({
      event_date: publishedAt ? todaySLT(new Date(publishedAt)) : todaySLT(),
      factor_key: factor.key,
      direction: factor.direction === 'up' ? 1 : -1,
      title,
      article_id: result.article_id,
      source: 'llm',
    }));
  if (rows.length === 0) return;
  const { error } = await getServiceClient()
    .from('market_events')
    .upsert(rows, { onConflict: 'event_date,factor_key,direction', ignoreDuplicates: true });
  throwIfWriteFailed(error, 'Saving macro events');
}

const handler = createJobRoute('summarize', async () => {
  const deadline = new Deadline(AI_JOB_TIME_MS);
  const db = getServiceClient();
  const tracked = await getTrackedStocks();
  const stockIdBySymbol = new Map(tracked.map((stock) => [stock.symbol, stock.id]));
  const symbolList = tracked.map((stock) => `${stock.symbol} (${stock.name})`).join('; ');

  let processed = 0;
  let llmCalls = 0;
  let note: string | undefined;
  let lastRaceStartedAt: number | null = null;

  for (let batchIndex = 0; batchIndex < MAX_BATCHES_PER_RUN; batchIndex++) {
    if (!deadline.hasTimeFor(MIN_TIME_FOR_BATCH_MS)) {
      note = 'time limit reached; the next run continues';
      break;
    }
    // Official disclosures first, then newest.
    const { data: articles } = await db
      .from('news_articles')
      .select('id, title, source, published_at, body_text')
      .eq('status', 'linked')
      .order('source_weight', { ascending: false })
      .order('published_at', { ascending: false })
      .limit(ARTICLES_PER_CALL);
    if (!articles || articles.length === 0) break;

    const userPrompt =
      `Tracked stocks: ${symbolList || 'none'}\n\nArticles:\n` +
      JSON.stringify(
        articles.map((article) => ({
          article_id: article.id,
          title: article.title,
          source: article.source,
          date: article.published_at,
          text: (article.body_text ?? '').slice(0, BODY_CHARS_FOR_LLM),
        })),
      );

    try {
      lastRaceStartedAt = await paceRace(lastRaceStartedAt, deadline, MIN_TIME_FOR_BATCH_MS);
      llmCalls += 1;
      const { data, model } = await askJsonRace(SUMMARIZER_SYSTEM, userPrompt, articleSummaryBatchSchema, deadline, {
        parallel: RACE_MODELS,
        callLimitMs: RACE_CALL_LIMIT_MS,
      });
      const articleById = new Map(articles.map((article) => [article.id, article]));

      for (const result of data.results) {
        const article = articleById.get(result.article_id);
        if (!article) continue;

        if (result.scope === 'irrelevant') {
          const { error: skipError } = await db.from('news_articles').update({ status: 'skipped', scope: 'irrelevant' }).eq('id', result.article_id);
          throwIfWriteFailed(skipError, 'Marking article skipped');
          processed += 1;
          continue;
        }

        const { error: summaryError } = await db.from('article_summaries').upsert({
          article_id: result.article_id,
          summary: result.summary,
          sentiment: result.sentiment,
          impact: result.impact,
          horizon: result.horizon,
          key_points: result.key_points,
          model,
        });
        throwIfWriteFailed(summaryError, 'Saving summary');
        await saveMacroEvents(result, article.title, article.published_at);

        const extraLinks = result.stocks
          .map((symbol) => stockIdBySymbol.get(symbol))
          .filter((stockId): stockId is number => stockId !== undefined)
          .map((stockId) => ({ article_id: result.article_id, stock_id: stockId, match_type: 'llm', relevance: LLM_STOCK_RELEVANCE }));
        if (extraLinks.length > 0) {
          const { error: extraLinkError } = await db
            .from('article_stock_links')
            .upsert(extraLinks, { onConflict: 'article_id,stock_id', ignoreDuplicates: true });
          throwIfWriteFailed(extraLinkError, 'Saving extra article links');
        }

        const { error: statusError } = await db.from('news_articles').update({ status: 'summarized', scope: result.scope }).eq('id', result.article_id);
        throwIfWriteFailed(statusError, 'Marking article summarized');
        processed += 1;
      }
    } catch (error) {
      if (error instanceof BudgetExhaustedError) {
        note = 'LLM budget exhausted; will continue on the next run';
        break;
      }
      if (error instanceof OutOfTimeError) {
        note = error.message;
        break;
      }
      note = `LLM batch failed: ${error instanceof Error ? error.message : 'unknown'}`.slice(0, 300);
      break; // articles stay "linked" and are retried next run
    }
  }

  const { count } = await db.from('news_articles').select('id', { count: 'exact', head: true }).eq('status', 'linked');
  return { processed, remaining: count ?? 0, llmCalls, note };
});

export { handler as GET, handler as POST };
