// The free models that passed the last test (table ai_models_daily, written by the pick-models job).
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { todaySLT } from '@/lib/dates';

const MAX_AGE_MS = 24 * 60 * 60 * 1000; // free models change by the day, so an older test says little
const CACHE_MS = 60_000;

export interface ModelTest {
  model: string;
  ok: boolean;
  ms: number;
  error: string | null;
}

export interface SavedModels {
  models: string[]; // passed, best first
  failed: string[]; // tested and failed: not used to fill a free place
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
    if (data && data.models.length > 0) {
      const tests = (data.tests ?? []) as ModelTest[];
      saved = { models: data.models, failed: tests.filter((test) => !test.ok).map((test) => test.model) };
    }
  } catch {
    // no database: use the ranked list
  }
  cached = { saved, readAt: Date.now() };
  return saved;
}

export async function saveModels(models: string[], tests: ModelTest[]): Promise<void> {
  const { error } = await getServiceClient()
    .from('ai_models_daily')
    .upsert({ day: todaySLT(), models, tests, checked_at: new Date().toISOString() }, { onConflict: 'day' });
  throwIfWriteFailed(error, "Saving today's AI models");
  cached = null;
}
