// Reads what the health check needs: newest prices and news, today's job runs, holidays and AI calls used.
// Works with the service client (bot, digest) or the signed-in user's client (Admin page): all of these tables are
// readable by any signed-in user.
import { SupabaseClient } from '@supabase/supabase-js';
import { addDays, minutesOfDaySLT, todaySLT } from '@/lib/dates';
import { dailyBudget } from '@/lib/llm/budget';
import { checkHealth, HealthReport } from './health';

const HOLIDAY_DAYS_BACK = 14;
const MAX_RUNS = 500;

export async function loadHealth(db: SupabaseClient): Promise<HealthReport> {
  const today = todaySLT();
  const startOfToday = new Date(`${today}T00:00:00+05:30`).toISOString();
  const [{ data: priceRow }, { data: runs }, { data: holidays }, { data: news }, { data: usage }] = await Promise.all([
    db.from('price_daily').select('trade_date').order('trade_date', { ascending: false }).limit(1).maybeSingle(),
    db.from('job_runs').select('job, status, started_at, error').gte('started_at', startOfToday).order('started_at', { ascending: false }).limit(MAX_RUNS),
    db.from('market_holidays').select('holiday_date').gte('holiday_date', addDays(today, -HOLIDAY_DAYS_BACK)).lte('holiday_date', today),
    db.from('news_articles').select('fetched_at').order('fetched_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('llm_usage').select('calls').eq('day', today).maybeSingle(),
  ]);
  return checkHealth({
    today,
    minutesOfDay: minutesOfDaySLT(),
    nowMs: Date.now(),
    holidays: new Set((holidays ?? []).map((row) => row.holiday_date as string)),
    latestPriceDate: priceRow?.trade_date ?? null,
    runs: (runs ?? []).map((row) => ({ job: row.job, status: row.status, startedAt: row.started_at, error: row.error })),
    llmUsed: usage?.calls ?? 0,
    llmBudget: dailyBudget(),
    newestNewsAt: news?.fetched_at ?? null,
  });
}
