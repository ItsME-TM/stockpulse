import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, todaySLT } from '@/lib/dates';
import { EXPOSURE_WINDOW_DAYS, MacroEventRow } from './exposure';

// Works with the service client (jobs) and the signed-in user's client (pages).
export async function loadRecentMacroEvents(client: SupabaseClient, days = EXPOSURE_WINDOW_DAYS): Promise<MacroEventRow[]> {
  const { data } = await client
    .from('market_events')
    .select('event_date, factor_key, direction, title')
    .gte('event_date', addDays(todaySLT(), -days))
    .order('event_date', { ascending: false });
  return (data ?? []) as MacroEventRow[];
}
