// Supabase service-role client for jobs and the bot. Skips row security, so always filter by user yourself.
import { createClient, SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

// Service-role client. Server routes only: it bypasses RLS.
export function getServiceClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  cachedClient = createClient(url, serviceKey, { auth: { persistSession: false } });
  return cachedClient;
}
