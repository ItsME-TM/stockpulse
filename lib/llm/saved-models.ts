// The free models that passed the last test (table ai_models_daily, written by the pick-models job).
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { todaySLT } from '@/lib/dates';

const MAX_AGE_MS = 24 * 60 * 60 * 1000; // free models change by the day, so an older test says little
const RECENT_OK_MS = 3 * 24 * 60 * 60 * 1000; // a model that worked in the last 3 days is worth a try even if it was busy in the test
const CACHE_MS = 60_000;

export interface ModelTest {
  model: string;
  ok: boolean;
  ms: number;
  error: string | null;
  last_ok?: string | null; // when it last passed (this check or an earlier one)
}

export interface SavedModels {
  models: string[]; // passed, best first
  recent: string[]; // failed this time but passed in the last 3 days, newest pass first: they fill the free places
}

// Pure: the saved check as the AI calls use it; null when it offers no model at all.
export function readSavedModels(models: string[], tests: ModelTest[], nowMs: number): SavedModels | null {
  const recent = tests
    .filter((test) => !test.ok && test.last_ok && nowMs - Date.parse(test.last_ok) < RECENT_OK_MS)
    .sort((a, b) => Date.parse(b.last_ok ?? '') - Date.parse(a.last_ok ?? ''))
    .map((test) => test.model)
    .filter((model) => !models.includes(model));
  return models.length + recent.length > 0 ? { models, recent } : null;
}

let cached: { saved: SavedModels | null; readAt: number } | null = null;

// null when there is no recent test, or the table doesn't exist yet (migration 0022): the caller then ranks the free list itself.
export async function loadSavedModels(): Promise<SavedModels | null> {
  if (cached && Date.now() - cached.readAt < CACHE_MS) return cached.saved;
  let saved: SavedModels | null = null;
  try {
    const { data } = await getServiceClient()
      .from('ai_models_daily')
      .select('models, tests')
      .gte('checked_at', new Date(Date.now() - MAX_AGE_MS).toISOString())
      .order('checked_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) saved = readSavedModels(data.models, (data.tests ?? []) as ModelTest[], Date.now());
  } catch {
    // no database: use the ranked list
  }
  cached = { saved, readAt: Date.now() };
  return saved;
}

// When each model last passed, from the newest saved check. Rows from before last_ok was saved count their check time.
export async function loadLastOk(): Promise<Map<string, string>> {
  const { data } = await getServiceClient().from('ai_models_daily').select('tests, checked_at').order('checked_at', { ascending: false }).limit(1).maybeSingle();
  const lastOk = new Map<string, string>();
  for (const test of (data?.tests ?? []) as ModelTest[]) {
    const passedAt = test.last_ok ?? (test.ok ? (data?.checked_at as string) : null);
    if (passedAt) lastOk.set(test.model, passedAt);
  }
  return lastOk;
}

export async function saveModels(models: string[], tests: ModelTest[]): Promise<void> {
  const { error } = await getServiceClient()
    .from('ai_models_daily')
    .upsert({ day: todaySLT(), models, tests, checked_at: new Date().toISOString() }, { onConflict: 'day' });
  throwIfWriteFailed(error, "Saving today's AI models");
  cached = null;
}
