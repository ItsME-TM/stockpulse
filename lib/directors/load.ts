// Reads director dealings from the database (stock page, Activity, digest, ideas).
import { SupabaseClient } from '@supabase/supabase-js';
import { DirectorDealingRow } from './dealings';

const MAX_ROWS = 500;

interface DealingFilter {
  since: string; // YYYY-MM-DD, announced on or after
  stockIds?: number[]; // leave out for the whole market
}

// Director dealings from our table (filled by the events job). Works with the user's or the service client.
export async function loadDealings(client: SupabaseClient, filter: DealingFilter): Promise<DirectorDealingRow[]> {
  if (filter.stockIds && filter.stockIds.length === 0) return [];
  let query = client
    .from('director_dealings')
    .select(
      'announcement_id, stock_id, announced_on, director_names, director_role, own_account, related_party, bought_shares, bought_value, sold_shares, sold_value, first_trade_date, last_trade_date, url, stocks(symbol)',
    )
    .gte('announced_on', filter.since)
    .order('announced_on', { ascending: false })
    .limit(MAX_ROWS);
  if (filter.stockIds) query = query.in('stock_id', filter.stockIds);
  const { data } = await query;
  return (data ?? []).map((row: any) => {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    return {
      announcementId: Number(row.announcement_id),
      stockId: row.stock_id,
      symbol: stock?.symbol ?? '?',
      announcedOn: row.announced_on,
      directorNames: row.director_names,
      directorRole: row.director_role,
      ownAccount: row.own_account !== false,
      relatedParty: row.related_party,
      boughtShares: Number(row.bought_shares),
      boughtValue: Number(row.bought_value),
      soldShares: Number(row.sold_shares),
      soldValue: Number(row.sold_value),
      firstTradeDate: row.first_trade_date,
      lastTradeDate: row.last_trade_date,
      url: row.url,
    };
  });
}
