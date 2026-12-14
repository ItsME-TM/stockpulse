// The 1-year (364-day) T-bill yield from the latest CBSL weekly auction, read from news headlines
// ("364-day Bill weighted average increases by 16bps to 8.19%"), so the T-bill rate fills itself in every week.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { resolveOwner } from '@/lib/db/owner';
import { readFeed } from '@/lib/sources/rss';

const LOOKBACK_DAYS = 21; // auctions are weekly; three weeks covers a missed week or a holiday
const MIN_RATE_PCT = 1; // anything outside this range is a misread headline, not a T-bill yield
const MAX_RATE_PCT = 40;
const GOOGLE_NEWS_QUERY = '"364-day" bill weighted average when:14d';

export interface Headline {
  title: string;
  publishedAt: string | null; // ISO date-time
}

export interface TbillReading {
  ratePct: number;
  publishedAt: string | null;
  title: string;
}

const RATE_AFTER = /(?:\bto|\bat|:)\s*(\d{1,2}(?:\.\d{1,3})?)\s*(?:%|per\s*cent)/i;
const ANY_RATE = /(\d{1,2}(?:\.\d{1,3})?)\s*(?:%|per\s*cent)/i;

// The 364-day yield in one headline, or null. Looks only after "364", prefers the number after "to" / "at" (the new
// level, not the change), and ignores values that can't be a yield.
export function tbillRateFromTitle(title: string): number | null {
  const at364 = title.search(/364[\s-]*day/i);
  if (at364 === -1 || !/bill|t-bill|treasury/i.test(title)) return null;
  // Stop at the next tenor, so "364-day 8.1%, 91-day 7.6%" reads 8.1, never 7.6.
  const rest = title.slice(at364 + 3);
  const nextTenor = rest.search(/\b(?:91|182)[\s-]*day/i);
  const part = nextTenor === -1 ? rest : rest.slice(0, nextTenor);
  const match = part.match(RATE_AFTER) ?? part.match(ANY_RATE);
  if (!match) return null;
  const rate = Number(match[1]);
  return Number.isFinite(rate) && rate >= MIN_RATE_PCT && rate <= MAX_RATE_PCT ? rate : null;
}

// The newest headline that states the 364-day yield.
export function latestTbillReading(headlines: Headline[]): TbillReading | null {
  const readings: TbillReading[] = [];
  for (const headline of headlines) {
    const ratePct = tbillRateFromTitle(headline.title);
    if (ratePct !== null) readings.push({ ratePct, publishedAt: headline.publishedAt, title: headline.title });
  }
  readings.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
  return readings[0] ?? null;
}

async function storedHeadlines(db: SupabaseClient): Promise<Headline[]> {
  const { data } = await db
    .from('news_articles')
    .select('title, published_at')
    .ilike('title', '%364%')
    .gte('published_at', addDays(todaySLT(), -LOOKBACK_DAYS))
    .limit(100);
  return (data ?? []).map((row) => ({ title: row.title as string, publishedAt: row.published_at as string | null }));
}

async function googleNewsHeadlines(): Promise<Headline[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(GOOGLE_NEWS_QUERY)}&hl=en-LK&gl=LK&ceid=LK:en`;
  try {
    const items = await readFeed(url);
    return items.map((item) => ({ title: item.title, publishedAt: item.publishedAt }));
  } catch {
    return []; // the stored headlines may still have it
  }
}

// Reads the latest yield and saves it as the T-bill rate (owner's settings, plus anyone else who already has settings).
// Returns a short note for the job log.
export async function refreshTbillRate(db: SupabaseClient): Promise<string> {
  const [stored, fromGoogle] = await Promise.all([storedHeadlines(db), googleNewsHeadlines()]);
  const reading = latestTbillReading([...stored, ...fromGoogle]);
  if (!reading) return 'T-bill rate: no auction headline found';

  const updatedAt = new Date().toISOString();
  const owner = await resolveOwner(db);
  if (owner) {
    const { error } = await db.from('user_settings').upsert({ user_id: owner, tbill_rate_pct: reading.ratePct, updated_at: updatedAt });
    if (error) return `T-bill rate: saving failed (${error.message})`;
  }
  const { error } = await db.from('user_settings').update({ tbill_rate_pct: reading.ratePct, updated_at: updatedAt }).not('user_id', 'is', null);
  if (error) return `T-bill rate: saving failed (${error.message})`;
  return `T-bill rate ${reading.ratePct}% (${(reading.publishedAt ?? '').slice(0, 10) || 'date unknown'})`;
}
