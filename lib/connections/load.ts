// Reads everything the Connections map needs. All of it is public market data and the same for every user, so each
// part is cached until the job that changes it clears it: boards and top-20 lists (HOLDERS_TAG: sector sync and
// shareholders jobs), price correlations (MARKET_DATA_TAG: market-data job). Only plain arrays are cached.
import { unstable_cache } from 'next/cache';
import { addDays, todaySLT } from '@/lib/dates';
import { getServiceClient } from '@/lib/db/server';
import { ANALYSIS_CACHE_SECONDS, HOLDERS_CACHE_SECONDS, HOLDERS_TAG, MARKET_DATA_TAG } from '@/lib/db/cache';
import { loadGroupsCached } from '@/lib/groups/load';
import { loadScreenerRows } from '@/lib/risk/load';
import { loadAdjustedSeries } from '@/lib/market/series-load';
import { Correlated, CORRELATION_DAYS, topCorrelations } from './correlation';
import { BIG_OWNER_PCT, ConnectionInputs, DirectorRow, OwnerRow } from './connections';

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;
const DATE_RANKS = 3; // the top rows of every list are read too, so each stock's newest list date is known
const PRICE_DAYS = Math.round(CORRELATION_DAYS * 1.6); // calendar days covering about a year of trading days

// Every company's board (before migration 0018 the table is missing: no director links).
async function readDirectors(): Promise<DirectorRow[]> {
  const db = getServiceClient();
  const rows: DirectorRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from('company_directors')
      .select('stock_id, director_key, name')
      .order('stock_id')
      .order('director_key')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) return rows;
    for (const row of data ?? []) rows.push({ stockId: Number(row.stock_id), key: row.director_key, name: row.name });
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return rows;
}

// Holders of BIG_OWNER_PCT or more in each stock's newest top-20 list.
async function readOwners(): Promise<OwnerRow[]> {
  const db = getServiceClient();
  const rows: { stockId: number; asOf: string; holderKey: string; holderName: string; pct: number | null }[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data } = await db
      .from('shareholder_snapshots')
      .select('stock_id, as_of, holder_key, holder_name, pct')
      .or(`rank.lte.${DATE_RANKS},pct.gte.${BIG_OWNER_PCT}`)
      .order('as_of', { ascending: false })
      .order('stock_id')
      .order('rank')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    for (const row of data ?? []) {
      rows.push({ stockId: Number(row.stock_id), asOf: row.as_of, holderKey: row.holder_key, holderName: row.holder_name, pct: row.pct === null ? null : Number(row.pct) });
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  const newest = new Map<number, string>();
  for (const row of rows) {
    const seen = newest.get(row.stockId);
    if (!seen || row.asOf > seen) newest.set(row.stockId, row.asOf);
  }
  return rows
    .filter((row) => row.asOf === newest.get(row.stockId) && row.pct !== null && row.pct >= BIG_OWNER_PCT)
    .map((row) => ({ stockId: row.stockId, holderKey: row.holderKey, holderName: row.holderName, pct: row.pct as number }));
}

// For every stock, the others its price moved most closely with (works through ~3 MB of prices, so the small result is cached).
async function readCorrelations(): Promise<[number, Correlated[]][]> {
  const series = await loadAdjustedSeries(getServiceClient(), addDays(todaySLT(), -PRICE_DAYS));
  if (series.error) return [];
  return Array.from(topCorrelations(series.stocks).entries());
}

const loadDirectorsCached = unstable_cache(readDirectors, ['connection-directors'], { revalidate: HOLDERS_CACHE_SECONDS, tags: [HOLDERS_TAG] });
const loadOwnersCached = unstable_cache(readOwners, ['connection-owners'], { revalidate: HOLDERS_CACHE_SECONDS, tags: [HOLDERS_TAG] });
const loadCorrelationsCached = unstable_cache(readCorrelations, ['connection-correlations'], { revalidate: ANALYSIS_CACHE_SECONDS, tags: [MARKET_DATA_TAG] });

export async function loadConnectionInputs(): Promise<ConnectionInputs> {
  const [rows, groupData, directors, owners, correlations] = await Promise.all([
    loadScreenerRows(),
    loadGroupsCached(),
    loadDirectorsCached(),
    loadOwnersCached(),
    loadCorrelationsCached(),
  ]);
  return {
    stocks: rows.map((row) => ({ id: row.id, symbol: row.symbol, name: row.name, sector: row.sector, marketCap: row.marketCap })),
    groups: groupData.groups,
    directors,
    owners,
    correlations: new Map(correlations),
  };
}
