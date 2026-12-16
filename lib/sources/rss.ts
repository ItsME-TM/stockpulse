// Reads RSS news feeds into a simple list of items.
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
  // Daily FT sector 20 = economy and markets (CBSL, CSE), sector 34 = company/business news.
  { key: 'daily_ft', url: 'https://www.ft.lk/rss/sectors/20', weight: 1.0 },
  { key: 'daily_ft_business', url: 'https://www.ft.lk/rss/sectors/34', weight: 0.8 },
  { key: 'daily_mirror_business', url: 'https://www.dailymirror.lk/rss/business/273', weight: 0.9 },
  { key: 'lbo', url: 'https://www.lankabusinessonline.com/feed/', weight: 0.9 },
  { key: 'newswire', url: 'https://www.newswire.lk/category/business/feed/', weight: 0.8 },
];

const parser = new Parser();

// HTML names that news sites use in RSS although XML does not define them (XML knows only amp, lt, gt, quot, apos).
const HTML_ENTITIES: Record<string, string> = {
  nbsp: '&#160;',
  ndash: '&#8211;',
  mdash: '&#8212;',
  lsquo: '&#8216;',
  rsquo: '&#8217;',
  ldquo: '&#8220;',
  rdquo: '&#8221;',
  hellip: '&#8230;',
  copy: '&#169;',
  reg: '&#174;',
  trade: '&#8482;',
};
const XML_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos']);
const CDATA = /(<!\[CDATA\[[\s\S]*?\]\]>)/;
const AMPERSAND = /&(#[0-9]+;|#x[0-9a-fA-F]+;|([A-Za-z][A-Za-z0-9]*);)?/g;

// Repairs the common ways news sites break their RSS, so one bad headline does not lose the whole feed:
// a bare "&" ("SEC & CSE ...", Daily Mirror, Dec 2026) and HTML-only names like &nbsp;. CDATA blocks are left alone,
// because "&" is allowed inside them. Pure.
export function repairFeedXml(xml: string): string {
  return xml
    .split(CDATA)
    .map((part) =>
      part.startsWith('<![CDATA[')
        ? part
        : part.replace(AMPERSAND, (match, entity: string | undefined, name: string | undefined) => {
            if (!entity) return '&amp;'; // a bare "&"
            if (!name || XML_ENTITIES.has(name)) return match; // numeric or a real XML entity
            return HTML_ENTITIES[name] ?? `&amp;${name};`; // unknown names show as plain text instead of breaking the feed
          }),
    )
    .join('');
}

// Parses as sent; only a feed that fails is repaired and parsed again, so good feeds are never touched.
async function parseFeed(xml: string) {
  try {
    return await parser.parseString(xml);
  } catch {
    return parser.parseString(repairFeedXml(xml));
  }
}

export async function readFeed(feedUrl: string): Promise<FeedItem[]> {
  const xml = await fetchText(feedUrl);
  const feed = await parseFeed(xml);
  return feed.items
    .filter((item) => item.title && item.link)
    .map((item) => ({
      title: item.title!.trim(),
      url: item.link!.trim(),
      publishedAt: item.isoDate ?? item.pubDate ?? null,
      snippet: (item.contentSnippet ?? '').slice(0, 1500) || null,
    }));
}
