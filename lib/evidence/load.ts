// Reads the saved event studies and turns them into short evidence sentences.
import { SupabaseClient } from '@supabase/supabase-js';
import { evidenceSentence, EventKind, SIGN_TO_KIND, StudyRow } from './studies';

const LONGER_HORIZON = 63;

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// The saved study results (written weekly by the evidence job). Empty before the first run or migration 0014.
export async function loadStudies(client: SupabaseClient): Promise<StudyRow[]> {
  const { data, error } = await client.from('event_studies').select('kind, horizon_days, cases, avg_excess_pct, median_excess_pct, beat_market_pct, avg_return_pct');
  if (error) return [];
  return (data ?? []).map((row) => ({
    kind: row.kind as EventKind,
    horizonDays: Number(row.horizon_days),
    cases: Number(row.cases),
    avgExcessPct: numberOrNull(row.avg_excess_pct),
    medianExcessPct: numberOrNull(row.median_excess_pct),
    beatMarketPct: numberOrNull(row.beat_market_pct),
    avgReturnPct: numberOrNull(row.avg_return_pct),
  }));
}

// Idea sign key -> "past cases" sentence, using the 3-month result (only when there are enough cases).
export async function loadEvidenceLines(client: SupabaseClient): Promise<Map<string, string>> {
  const studies = await loadStudies(client);
  const lines = new Map<string, string>();
  for (const [signKey, kind] of Object.entries(SIGN_TO_KIND)) {
    const row = studies.find((study) => study.kind === kind && study.horizonDays === LONGER_HORIZON);
    const sentence = row ? evidenceSentence(row) : null;
    if (sentence) lines.set(signKey, sentence);
  }
  return lines;
}
