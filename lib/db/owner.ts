import { SupabaseClient } from '@supabase/supabase-js';

// Whose portfolio the Telegram bot and the digest's personal parts use: TELEGRAM_USER_ID if set, otherwise the only
// user with holdings (the app is used by one person today). Null when it cannot tell.
export async function resolveOwner(db: SupabaseClient): Promise<string | null> {
  if (process.env.TELEGRAM_USER_ID) return process.env.TELEGRAM_USER_ID;
  const { data } = await db.from('holdings').select('user_id').limit(1000);
  const owners = Array.from(new Set((data ?? []).map((row) => row.user_id as string)));
  return owners.length === 1 ? owners[0] : null;
}
