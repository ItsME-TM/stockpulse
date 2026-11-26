// Loads your other assets (FDs, T-bills ...) and combines them with your shares into net worth.
import { SupabaseClient } from '@supabase/supabase-js';
import { todaySLT } from '@/lib/dates';
import { loadRiskInputs } from '@/lib/risk/load';
import { analysePortfolio } from '@/lib/risk/portfolio';
import { AssetKind, OtherAsset, summariseWealth, WealthSummary } from './wealth';

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Money outside shares. Empty before migration 0014.
export async function loadOtherAssets(client: SupabaseClient, userId?: string): Promise<OtherAsset[]> {
  let query = client.from('other_assets').select('id, kind, name, amount, rate_pct, start_date, maturity_date, notes').order('maturity_date', { ascending: true, nullsFirst: false });
  if (userId) query = query.eq('user_id', userId);
  const { data, error } = await query;
  if (error) return [];
  return (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind as AssetKind,
    name: row.name,
    amount: Number(row.amount),
    ratePct: numberOrNull(row.rate_pct),
    startDate: row.start_date,
    maturityDate: row.maturity_date,
    notes: row.notes,
  }));
}

// Website: the user's client (RLS). Bot and digest: the service client with userId.
export async function loadWealth(client: SupabaseClient, userId?: string, sharesValue?: number): Promise<WealthSummary> {
  let settingsQuery = client.from('user_settings').select('target_equity_pct');
  if (userId) settingsQuery = settingsQuery.eq('user_id', userId);
  const [assets, { data: settings }, shares] = await Promise.all([
    loadOtherAssets(client, userId),
    settingsQuery.maybeSingle(),
    sharesValue !== undefined ? Promise.resolve(sharesValue) : loadRiskInputs(client, userId).then((inputs) => analysePortfolio(inputs).totalValue),
  ]);
  return summariseWealth(shares, assets, todaySLT(), numberOrNull(settings?.target_equity_pct));
}
