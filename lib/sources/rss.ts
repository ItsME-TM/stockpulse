import Parser from 'rss-parser';
import { fetchText } from '@/lib/scraping/fetcher';

export interface FeedItem {
  title: string;
  url: string;
  publishedAt: string | null;
  snippet: string | null;
}

export interface FeedSource {
  key: string; // stored in news_articles.source
  url: string;
  weight: number;
}

// Start with RSS. Feed URLs can change, so they live in one list and show up in /admin source health.
export const GENERAL_FEEDS: FeedSource[] = [
  { key: 'economynext', url: 'https://economynext.com/feed/', weight: 1.0 },
  // Daily FT sector 20 = economy and markets (CBSL, CSE), sector 34 = company/business news.
  { key: 'daily_ft', url: 'https://www.ft.lk/rss/sectors/20', weight: 1.0 },
  { key: 'daily_ft_business', url: 'https://www.ft.lk/rss/sectors/34', weight: 0.8 },
  { key: 'daily_mirror_business', url: 'https://www.dailymirror.lk/rss/business/273', weight: 0.9 },
  { key: 'lbo', url: 'https://www.lankabusinessonline.com/feed/', weight: 0.9 },
  { key: 'newswire', url: 'https://www.newswire.lk/category/business/feed/', weight: 0.8 },
];

const parser = new Parser();

export async function readFeed(feedUrl: string): Promise<FeedItem[]> {
  const xml = await fetchText(feedUrl);
  const feed = await parser.parseString(xml);
  return feed.items
    .filter((item) => item.title && item.link)
    .map((item) => ({
      title: item.title!.trim(),
      url: item.link!.trim(),
      publishedAt: item.isoDate ?? item.pubDate ?? null,
      snippet: (item.contentSnippet ?? '').slice(0, 1500) || null,
    }));
}
