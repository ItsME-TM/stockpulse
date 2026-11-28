// Reads the recorded share actions (splits, bonus, scrip, rights) for some stocks.
import { SupabaseClient } from '@supabase/supabase-js';
import { ShareAction, ShareActionKind } from './actions';

export interface SavedShareAction extends ShareAction {
  id: number;
  createdBy: string | null;
}

function toAction(row: any): SavedShareAction {
  return {
    id: Number(row.id),
    stockId: Number(row.stock_id),
    kind: row.kind as ShareActionKind,
    exDate: row.ex_date,
    newShares: Number(row.new_shares),
    perHeld: Number(row.per_held),
    issuePrice: row.issue_price === null ? null : Number(row.issue_price),
    note: row.note,
    url: row.url,
    createdBy: row.created_by,
  };
}

// stock id -> its actions, oldest first. An empty map when the table doesn't exist yet (migration 0016 not run).
export async function loadShareActions(client: SupabaseClient, stockIds?: number[]): Promise<Map<number, SavedShareAction[]>> {
  let query = client.from('share_actions').select('id, stock_id, kind, ex_date, new_shares, per_held, issue_price, note, url, created_by').order('ex_date');
  if (stockIds) query = query.in('stock_id', stockIds);
  const { data } = await query;
  const byStock = new Map<number, SavedShareAction[]>();
  for (const row of data ?? []) {
    const action = toAction(row);
    const list = byStock.get(action.stockId) ?? [];
    list.push(action);
    byStock.set(action.stockId, list);
  }
  return byStock;
}
