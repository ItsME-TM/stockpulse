// Reads what the business groups are built from: every stock's name and the big stakes in the top-20 lists.
import { SupabaseClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import { getServiceClient } from '@/lib/db/server';
import { HOLDERS_CACHE_SECONDS, HOLDERS_TAG } from '@/lib/db/cache';
import { BigHolderRow, buildGroups, GROUP_HOLDING_PCT, GroupMembership, GroupStock } from './groups';

const PAGE_SIZE = 1000;
const MAX_PAGES = 10;
const DATE_RANKS = 3; // the top rows of every list are read too, so each stock's newest list date is known

// Paged: big stakes plus the top rows of every list, newest first.
async function loadBigHolderRows(client: SupabaseClient): Promise<BigHolderRow[]> {
  const rows: BigHolderRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data } = await client
      .from('shareholder_snapshots')
      .select('stock_id, as_of, holder_key, pct')
      .or(`rank.lte.${DATE_RANKS},pct.gte.${GROUP_HOLDING_PCT}`)
      .order('as_of', { ascending: false })
      .order('stock_id')
      .order('rank')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    for (const row of data ?? []) {
      rows.push({ stockId: Number(row.stock_id), asOf: row.as_of, holderKey: row.holder_key, pct: row.pct === null ? null : Number(row.pct) });
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return rows;
}

export interface GroupData {
  groups: Map<number, GroupMembership>;
  symbols: Map<number, string>;
}

interface GroupInputs {
  stocks: GroupStock[];
  rows: BigHolderRow[];
}

async function loadGroupInputs(client: SupabaseClient): Promise<GroupInputs> {
  const [{ data: stockRows }, rows] = await Promise.all([client.from('stocks').select('id, symbol, name').eq('is_active', true), loadBigHolderRows(client)]);
  const stocks: GroupStock[] = (stockRows ?? []).map((row) => ({ id: Number(row.id), symbol: row.symbol, name: row.name }));
  return { stocks, rows };
}

function groupDataFrom(inputs: GroupInputs): GroupData {
  return {
    groups: buildGroups(inputs.stocks, inputs.rows),
    symbols: new Map(inputs.stocks.map((stock) => [stock.id, stock.symbol])),
  };
}

export async function loadGroups(client: SupabaseClient): Promise<GroupData> {
  return groupDataFrom(await loadGroupInputs(client));
}

// The same for every user and it only changes when a new top-20 list is read, so the rows are cached (the shareholders
// job clears it). Only plain arrays are cached: Maps don't survive the cache, so the groups are rebuilt (fast, no I/O).
const loadGroupInputsCached = unstable_cache(async () => loadGroupInputs(getServiceClient()), ['group-inputs'], {
  revalidate: HOLDERS_CACHE_SECONDS,
  tags: [HOLDERS_TAG],
});

export async function loadGroupsCached(): Promise<GroupData> {
  return groupDataFrom(await loadGroupInputsCached());
}
