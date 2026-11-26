// Builds Google News RSS searches for each company (free per-company news).
import { FeedItem, readFeed } from './rss';

export const GOOGLE_NEWS_WEIGHT = 0.8;
const WINDOW = 'when:7d';

// Per-company news gathered from many outlets, for free.
export function googleNewsUrl(searchTerm: string): string {
  const query = encodeURIComponent(`"${searchTerm}" ${WINDOW}`);
  return `https://news.google.com/rss/search?q=${query}&hl=en-LK&gl=LK&ceid=LK:en`;
}

export async function fetchGoogleNews(searchTerm: string): Promise<FeedItem[]> {
  return readFeed(googleNewsUrl(searchTerm));
}
