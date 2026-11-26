// Saves and reads the learned score weights and confidence map (scoring_calibration).
import { SupabaseClient } from '@supabase/supabase-js';
import { throwIfWriteFailed } from '@/lib/db/write';
import { buildCalibration, Calibration, CalibrationSample, DEFAULT_WEIGHTS } from './calibration';

const CALIBRATION_ID = 1;
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Every scored signal with the score parts it was built from. JSON paths keep the big snapshot (news text) out of the reply.
async function loadSamples(db: SupabaseClient): Promise<CalibrationSample[]> {
  const samples: CalibrationSample[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await db
      .from('prediction_outcomes')
      .select(
        'analysis_id, ret_5d, hit_5d, stock_analysis!inner(confidence, technical:inputs_snapshot->computed_scores->technical_score, news:inputs_snapshot->computed_scores->news_score, mood:inputs_snapshot->computed_scores->market_mood, raw_confidence:inputs_snapshot->computed_scores->raw_confidence)',
      )
      .not('ret_5d', 'is', null)
      .order('analysis_id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    for (const row of (data ?? []) as any[]) {
      const analysis = Array.isArray(row.stock_analysis) ? row.stock_analysis[0] : row.stock_analysis;
      samples.push({
        // Calibrate the raw confidence (before any earlier adjustment), so adjustments do not stack up.
        confidence: numberOrNull(analysis?.raw_confidence) ?? numberOrNull(analysis?.confidence),
        hit5d: row.hit_5d,
        return5dPct: numberOrNull(row.ret_5d),
        technical: numberOrNull(analysis?.technical),
        news: numberOrNull(analysis?.news),
        mood: numberOrNull(analysis?.mood),
      });
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return samples;
}

export async function refreshCalibration(db: SupabaseClient): Promise<Calibration> {
  const calibration = buildCalibration(await loadSamples(db));
  const { error } = await db.from('scoring_calibration').upsert({
    id: CALIBRATION_ID,
    weights: calibration.weights,
    confidence_map: calibration.confidenceMap,
    samples: calibration.samples,
    notes: calibration.notes,
    updated_at: new Date().toISOString(),
  });
  throwIfWriteFailed(error, 'Saving scoring calibration');
  return calibration;
}

// The saved calibration, or the defaults (before the first evaluate run or migration 0014).
export async function loadCalibration(client: SupabaseClient): Promise<Calibration & { updatedAt: string | null }> {
  const { data, error } = await client.from('scoring_calibration').select('weights, confidence_map, samples, notes, updated_at').eq('id', CALIBRATION_ID).maybeSingle();
  if (error || !data) return { weights: DEFAULT_WEIGHTS, confidenceMap: [], samples: 0, notes: [], updatedAt: null };
  return {
    weights: data.weights ?? DEFAULT_WEIGHTS,
    confidenceMap: data.confidence_map ?? [],
    samples: Number(data.samples ?? 0),
    notes: data.notes ?? [],
    updatedAt: data.updated_at,
  };
}
