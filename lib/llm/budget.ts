import { getServiceClient } from '@/lib/db/server';
import { todaySLT } from '@/lib/dates';

const DEFAULT_DAILY_BUDGET = 45;

export function dailyBudget(): number {
  const configured = Number(process.env.LLM_DAILY_BUDGET);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_DAILY_BUDGET;
}

// Takes one call from today's budget. Returns false when the budget is used up (calls are counted
// BEFORE sending, because failed calls also count against the OpenRouter limit).
export async function consumeBudget(): Promise<boolean> {
  const db = getServiceClient();
  const { data, error } = await db.rpc('consume_llm_budget', { p_day: todaySLT(), p_limit: dailyBudget() });
  if (error) throw new Error(`budget check failed: ${error.message}`);
  return typeof data === 'number' && data >= 0;
}

export async function callsUsedToday(): Promise<number> {
  const db = getServiceClient();
  const { data } = await db.from('llm_usage').select('calls').eq('day', todaySLT()).maybeSingle();
  return data?.calls ?? 0;
}
