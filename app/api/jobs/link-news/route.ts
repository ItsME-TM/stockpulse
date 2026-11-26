// Job: links new articles to the stocks they mention (rules, no LLM) and flags market-wide news.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { getTrackedStocks } from '@/lib/db/tracked';
import { looksLikeMarketNews, matchStocks } from '@/lib/matching/matcher';
import { extractArticleText } from '@/lib/scraping/extract';

export const maxDuration = 60;

const ARTICLES_PER_RUN = 60;
const FULL_TEXT_FETCHES_PER_RUN = 12; // each fetch waits ~1s per domain, so keep this small

// Rules only, no LLM: link articles to tracked stocks, flag market news, drop everything else.
const handler = createJobRoute('link-news', async () => {
  const db = getServiceClient();
  const tracked = await getTrackedStocks();

  const { data: articles } = await db
    .from('news_articles')
    .select('id, url, title, body_text, source')
    .eq('status', 'new')
    .order('published_at', { ascending: false })
    .limit(ARTICLES_PER_RUN);

  let fullTextFetches = 0;
  let processed = 0;

  for (const article of articles ?? []) {
    const matches = matchStocks(article.title, article.body_text, tracked);
    const isMarket = looksLikeMarketNews(article.title, article.body_text);

    if (matches.length === 0 && !isMarket) {
      const { error: skipError } = await db.from('news_articles').update({ status: 'skipped', scope: 'irrelevant' }).eq('id', article.id);
      throwIfWriteFailed(skipError, 'Marking article skipped');
      processed += 1;
      continue;
    }

    let bodyText = article.body_text;
    if (article.source !== 'cse_announcement' && fullTextFetches < FULL_TEXT_FETCHES_PER_RUN) {
      fullTextFetches += 1;
      const fullText = await extractArticleText(article.url);
      if (fullText) bodyText = fullText;
    }

    if (matches.length > 0) {
      const { error: linkError } = await db.from('article_stock_links').upsert(
        matches.map((match) => ({
          article_id: article.id,
          stock_id: match.stockId,
          match_type: match.matchType,
          relevance: match.relevance,
        })),
      );
      throwIfWriteFailed(linkError, 'Saving article links');
    }

    const { error: statusError } = await db
      .from('news_articles')
      .update({ status: 'linked', scope: matches.length > 0 ? 'company' : 'market', body_text: bodyText })
      .eq('id', article.id);
    throwIfWriteFailed(statusError, 'Marking article linked');
    processed += 1;
  }

  const { count } = await db.from('news_articles').select('id', { count: 'exact', head: true }).eq('status', 'new');
  return { processed, remaining: count ?? 0 };
});

export { handler as GET, handler as POST };
