// Job: collects news from RSS feeds, Google News and CSE announcements -> news_articles.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStocks } from '@/lib/db/tracked';
import { contentHash, urlHash } from '@/lib/scraping/hash';
import { fetchAnnouncements } from '@/lib/sources/cse';
import { fetchGoogleNews, GOOGLE_NEWS_WEIGHT } from '@/lib/sources/google-news';
import { FeedItem, GENERAL_FEEDS, readFeed } from '@/lib/sources/rss';

export const maxDuration = 60;

const CSE_ANNOUNCEMENT_WEIGHT = 1.5;
const MAX_ARTICLE_AGE_DAYS = 14;

interface NewArticle {
  url: string;
  title: string;
  published_at: string | null;
  source: string;
  source_weight: number;
  body_text: string | null;
}

function isFreshEnough(publishedAt: string | null): boolean {
  if (!publishedAt) return true;
  const ageMs = Date.now() - new Date(publishedAt).getTime();
  return ageMs < MAX_ARTICLE_AGE_DAYS * 24 * 60 * 60 * 1000;
}

function toArticles(items: FeedItem[], source: string, weight: number): NewArticle[] {
  return items
    .filter((item) => isFreshEnough(item.publishedAt))
    .map((item) => ({
      url: item.url,
      title: item.title,
      published_at: item.publishedAt ? new Date(item.publishedAt).toISOString() : null,
      source,
      source_weight: weight,
      body_text: item.snippet, // replaced with the full text later, only for relevant articles
    }));
}

// Collects raw articles only. Matching, text extraction and the LLM run in later steps.
const handler = createJobRoute('scrape-news', async () => {
  const collected: NewArticle[] = [];
  const failures: string[] = [];
  const mainSourceFailures: string[] = []; // news sites and CSE announcements; Google News misses for single stocks are routine

  for (const feed of GENERAL_FEEDS) {
    try {
      collected.push(...toArticles(await readFeed(feed.url), feed.key, feed.weight));
    } catch (error) {
      const reason = `${feed.key}: ${error instanceof Error ? error.message : 'failed'}`;
      failures.push(reason);
      mainSourceFailures.push(reason.split('\n')[0]);
    }
  }

  const tracked = await getTrackedStocks();
  for (const stock of tracked) {
    const searchTerm = stock.aliases[0] ?? stock.name;
    try {
      collected.push(...toArticles(await fetchGoogleNews(searchTerm), 'google_news', GOOGLE_NEWS_WEIGHT));
    } catch (error) {
      failures.push(`google_news(${stock.symbol}): ${error instanceof Error ? error.message : 'failed'}`);
    }
  }

  try {
    const announcements = await fetchAnnouncements();
    for (const announcement of announcements) {
      const title = announcement.symbol ? `${announcement.symbol}: ${announcement.title}` : announcement.title;
      collected.push({
        url: announcement.url,
        title,
        published_at: announcement.publishedAt,
        source: 'cse_announcement',
        source_weight: CSE_ANNOUNCEMENT_WEIGHT,
        body_text: announcement.category,
      });
    }
  } catch (error) {
    const reason = `cse_announcement: ${error instanceof Error ? error.message : 'failed'}`;
    failures.push(reason);
    mainSourceFailures.push(reason.split('\n')[0]);
  }

  // Dedupe inside this batch by url hash and by title hash (same story from several outlets).
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const unique: (NewArticle & { url_hash: string; content_hash: string })[] = [];
  for (const article of collected) {
    const hashOfUrl = urlHash(article.url);
    const hashOfTitle = contentHash(article.title);
    if (seenUrls.has(hashOfUrl) || seenTitles.has(hashOfTitle)) continue;
    seenUrls.add(hashOfUrl);
    seenTitles.add(hashOfTitle);
    unique.push({ ...article, url_hash: hashOfUrl, content_hash: hashOfTitle });
  }

  // Dedupe against what is already stored.
  const db = getServiceClient();
  const knownTitles = new Set<string>();
  const titleHashes = unique.map((article) => article.content_hash);
  for (let start = 0; start < titleHashes.length; start += 200) {
    const { data } = await db.from('news_articles').select('content_hash').in('content_hash', titleHashes.slice(start, start + 200));
    (data ?? []).forEach((row) => knownTitles.add(row.content_hash));
  }
  const fresh = unique.filter((article) => !knownTitles.has(article.content_hash));

  let inserted = 0;
  for (let start = 0; start < fresh.length; start += 100) {
    const { data } = await db
      .from('news_articles')
      .upsert(fresh.slice(start, start + 100), { onConflict: 'url_hash', ignoreDuplicates: true })
      .select('id');
    inserted += data?.length ?? 0;
  }

  return {
    processed: inserted,
    note: failures.length > 0 ? `sources failed: ${failures.join(' | ')}`.slice(0, 500) : undefined,
    warning: mainSourceFailures.length > 0 ? `news sources failed: ${mainSourceFailures.join(' | ')}` : undefined,
  };
});

export { handler as GET, handler as POST };
