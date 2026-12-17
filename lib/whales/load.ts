// Reads the Whales data: your tracked investors, their holdings from the top-20 lists, and one feed of their moves.
// Works with the signed-in user's client (RLS keeps whale lists private) or the service client plus a userId (bot, jobs).
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { getLastCloses } from '@/lib/db/queries';
import { loadDealings } from '@/lib/directors/load';
import { dealingAction } from '@/lib/directors/dealings';
import { OwnershipHolder } from './concentration';
import { buildHoldings, SnapshotRow, WhaleHolding } from './holdings';
import { findWhaleForKey, findWhaleInText, likePatterns, WhaleIdentity } from './match';
import { MoveKind, moveSentence } from './moves';

const MAX_SNAPSHOT_ROWS = 2000;
const MAX_MOVE_ROWS = 300;
const FEED_DAYS = 365;
const FEED_LIMIT = 60;
const TOP_RANKS_FOR_DATES = 3; // reading a few top rows per list is enough to know which list dates exist
const DISCLOSURE_TYPES = ['disclosure_major_shareholding', 'disclosure_takeover'];

export interface Whale extends WhaleIdentity {
  notes: string | null;
}

export interface WhaleWithHoldings extends Whale {
  holdings: (WhaleHolding & { valueRs: number | null })[];
  totalValueRs: number;
}

export type FeedKind = 'top20' | 'dealing' | 'disclosure';

export interface FeedItem {
  date: string;
  whaleId: number;
  whaleName: string;
  stockId: number;
  symbol: string;
  kind: FeedKind;
  move: MoveKind | null; // top-20 changes only
  text: string;
  url: string | null;
}

function firstOf<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export async function loadWhales(client: SupabaseClient, userId?: string): Promise<Whale[]> {
  let query = client.from('whales').select('id, name, aliases, notes').order('name');
  if (userId) query = query.eq('user_id', userId);
  const { data } = await query;
  return (data ?? []).map((row) => ({ id: Number(row.id), name: row.name, aliases: row.aliases ?? [], notes: row.notes }));
}

// PostgREST "or" filter: holder_key ilike any of the whales' name keys. Keys only hold A-Z, 0-9 and spaces (nameKey),
// and each value is double-quoted, so a typed alias can never change the filter itself.
function holderKeyFilter(whales: Whale[]): string | null {
  const patterns = likePatterns(whales);
  if (patterns.length === 0) return null;
  return patterns.map((pattern) => `holder_key.ilike."${pattern}"`).join(',');
}

async function loadMatchingSnapshots(client: SupabaseClient, filter: string) {
  const { data } = await client
    .from('shareholder_snapshots')
    .select('stock_id, as_of, holder_key, holder_name, shares, pct, stocks(symbol)')
    .or(filter)
    .order('as_of', { ascending: false })
    .limit(MAX_SNAPSHOT_ROWS);
  return (data ?? []).map((row: any) => ({
    stock_id: Number(row.stock_id),
    symbol: firstOf<{ symbol: string }>(row.stocks)?.symbol ?? '?',
    as_of: row.as_of as string,
    holder_key: row.holder_key as string,
    holder_name: row.holder_name as string,
    shares: Number(row.shares),
    pct: row.pct === null ? null : Number(row.pct),
  }));
}

// Every list date on file for these stocks, newest first.
export async function loadListDates(client: SupabaseClient, stockIds: number[]): Promise<Map<number, string[]>> {
  const dates = new Map<number, string[]>();
  if (stockIds.length === 0) return dates;
  const { data } = await client
    .from('shareholder_snapshots')
    .select('stock_id, as_of')
    .in('stock_id', stockIds)
    .lte('rank', TOP_RANKS_FOR_DATES)
    .order('as_of', { ascending: false })
    .limit(MAX_SNAPSHOT_ROWS);
  for (const row of data ?? []) {
    const list = dates.get(Number(row.stock_id)) ?? [];
    if (!list.includes(row.as_of)) list.push(row.as_of);
    dates.set(Number(row.stock_id), list);
  }
  return dates;
}

export async function loadWhaleHoldings(client: SupabaseClient, whales: Whale[]): Promise<WhaleWithHoldings[]> {
  const filter = holderKeyFilter(whales);
  if (!filter) return whales.map((whale) => ({ ...whale, holdings: [], totalValueRs: 0 }));

  const rows = await loadMatchingSnapshots(client, filter);
  const rowsByWhale = new Map<number, SnapshotRow[]>();
  for (const row of rows) {
    const whale = findWhaleForKey(row.holder_key, whales);
    if (!whale) continue; // the ilike matched part of a word; the whole-word check says no
    const list = rowsByWhale.get(whale.id) ?? [];
    list.push(row);
    rowsByWhale.set(whale.id, list);
  }

  const stockIds = Array.from(new Set(rows.map((row) => row.stock_id)));
  const [listDates, closes] = await Promise.all([loadListDates(client, stockIds), getLastCloses(client, stockIds)]);

  return whales.map((whale) => {
    const holdings = buildHoldings(rowsByWhale.get(whale.id) ?? [], listDates).map((holding) => {
      const close = closes.get(holding.stockId)?.close;
      return { ...holding, valueRs: close === undefined ? null : holding.shares * close };
    });
    const totalValueRs = holdings.filter((holding) => holding.inLatestList).reduce((sum, holding) => sum + (holding.valueRs ?? 0), 0);
    return { ...whale, holdings, totalValueRs };
  });
}

async function loadTop20Feed(client: SupabaseClient, whales: Whale[], filter: string): Promise<FeedItem[]> {
  const { data } = await client
    .from('holder_moves')
    .select('stock_id, as_of, holder_key, holder_name, move, shares_before, shares_after, pct_before, pct_after, published_on, stocks(symbol)')
    .or(filter)
    .order('as_of', { ascending: false })
    .limit(MAX_MOVE_ROWS);
  const items: FeedItem[] = [];
  for (const row of (data ?? []) as any[]) {
    const whale = findWhaleForKey(row.holder_key, whales);
    if (!whale) continue;
    const symbol = firstOf<{ symbol: string }>(row.stocks)?.symbol ?? '?';
    const move = {
      holderName: row.holder_name as string,
      move: row.move as MoveKind,
      sharesBefore: row.shares_before === null ? null : Number(row.shares_before),
      sharesAfter: row.shares_after === null ? null : Number(row.shares_after),
      pctBefore: row.pct_before === null ? null : Number(row.pct_before),
      pctAfter: row.pct_after === null ? null : Number(row.pct_after),
    };
    items.push({
      date: row.published_on ?? row.as_of,
      whaleId: whale.id,
      whaleName: whale.name,
      stockId: Number(row.stock_id),
      symbol,
      kind: 'top20',
      move: move.move,
      text: `${moveSentence(move, symbol)} (list of ${row.as_of})`,
      url: null,
    });
  }
  return items;
}

async function loadDealingFeed(client: SupabaseClient, whales: Whale[], since: string): Promise<FeedItem[]> {
  const items: FeedItem[] = [];
  for (const dealing of await loadDealings(client, { since })) {
    const whale = findWhaleInText(dealing.directorNames, whales) ?? findWhaleInText(dealing.relatedParty, whales);
    if (!whale) continue;
    items.push({
      date: dealing.lastTradeDate ?? dealing.announcedOn ?? since,
      whaleId: whale.id,
      whaleName: whale.name,
      stockId: dealing.stockId,
      symbol: dealing.symbol,
      kind: 'dealing',
      move: null,
      text: dealingAction(dealing), // the row already shows the stock and the date
      url: dealing.url,
    });
  }
  return items;
}

// 5%+ stake and take-over announcements whose title names one of your investors.
async function loadDisclosureFeed(client: SupabaseClient, whales: Whale[], since: string): Promise<FeedItem[]> {
  const { data } = await client
    .from('activity_signals')
    .select('stock_id, trade_date, details, stocks(symbol), news_articles(url)')
    .in('signal_type', DISCLOSURE_TYPES)
    .gte('trade_date', since)
    .order('trade_date', { ascending: false })
    .limit(MAX_MOVE_ROWS);
  const items: FeedItem[] = [];
  for (const row of (data ?? []) as any[]) {
    const title: string | null = row.details?.title ?? null;
    const whale = findWhaleInText(title, whales);
    if (!whale || !title) continue;
    items.push({
      date: row.trade_date,
      whaleId: whale.id,
      whaleName: whale.name,
      stockId: Number(row.stock_id),
      symbol: firstOf<{ symbol: string }>(row.stocks)?.symbol ?? '?',
      kind: 'disclosure',
      move: null,
      text: title,
      url: firstOf<{ url: string }>(row.news_articles)?.url ?? null, // the announcement saved by the news job
    });
  }
  return items;
}

// Pure: newest first, capped.
export function sortFeed(items: FeedItem[], limit: number = FEED_LIMIT): FeedItem[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

export async function loadWhaleFeed(client: SupabaseClient, whales: Whale[]): Promise<FeedItem[]> {
  const filter = holderKeyFilter(whales);
  if (!filter) return [];
  const since = addDays(todaySLT(), -FEED_DAYS);
  const [top20, dealings, disclosures] = await Promise.all([
    loadTop20Feed(client, whales, filter),
    loadDealingFeed(client, whales, since),
    loadDisclosureFeed(client, whales, since),
  ]);
  return sortFeed([...top20, ...dealings, ...disclosures]);
}

// How many top-20 lists are on file at all (to tell a new user to run the shareholders job first).
export async function countSnapshotLists(client: SupabaseClient): Promise<number> {
  const { count } = await client.from('shareholder_snapshots').select('stock_id', { count: 'exact', head: true }).eq('rank', 1);
  return count ?? 0;
}

export interface StockOwnership {
  stockId: number;
  asOf: string;
  holders: OwnershipHolder[];
  publicHoldingPct: number | null;
}

const ROWS_FOR_ONE_LIST = 40; // a list has up to 20 rows; reading two lists' worth always covers the newest one

// The newest top-20 list for each stock (one small query per stock; used for a stock page or your holdings).
export async function loadOwnership(client: SupabaseClient, stockIds: number[]): Promise<Map<number, StockOwnership>> {
  const ownership = new Map<number, StockOwnership>();
  await Promise.all(
    stockIds.map(async (stockId) => {
      const { data } = await client
        .from('shareholder_snapshots')
        .select('as_of, rank, holder_name, holder_key, shares, pct, financial_reports(public_holding_pct)')
        .eq('stock_id', stockId)
        .order('as_of', { ascending: false })
        .order('rank', { ascending: true })
        .limit(ROWS_FOR_ONE_LIST);
      const rows = (data ?? []) as any[];
      if (rows.length === 0) return;
      const asOf = rows[0].as_of as string;
      const newest = rows.filter((row) => row.as_of === asOf);
      const report = firstOf<{ public_holding_pct: number | null }>(newest[0].financial_reports);
      ownership.set(stockId, {
        stockId,
        asOf,
        holders: newest.map((row) => ({
          rank: Number(row.rank),
          holder_name: row.holder_name,
          holder_key: row.holder_key,
          shares: Number(row.shares),
          pct: row.pct === null ? null : Number(row.pct),
        })),
        publicHoldingPct: report?.public_holding_pct === null || report?.public_holding_pct === undefined ? null : Number(report.public_holding_pct),
      });
    }),
  );
  return ownership;
}
