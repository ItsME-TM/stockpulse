// Saves and reads the learned score weights and confidence map (scoring_calibration).
import { SupabaseClient } from '@supabase/supabase-js';
import { throwIfWriteFailed } from '@/lib/db/write';
import { buildCalibration, Calibration, CalibrationSample, DEFAULT_NUDGE, DEFAULT_WEIGHTS, NudgeCalibration } from './calibration';
import { excessReturn, gradeSignal, holdBandPct, withAllParts } from './scores';

const CALIBRATION_ID = 1;
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Every scored signal with the score parts it was built from. JSON paths keep the big snapshot (news text) out of the reply.
// Hits and returns are taken against the ASPI here (not the stored hit), so older raw-graded rows count the same way.
async function loadSamples(db: SupabaseClient): Promise<CalibrationSample[]> {
  const samples: CalibrationSample[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await db
      .from('prediction_outcomes')
      .select(
        'analysis_id, ret_5d, aspi_ret_5d, stock_analysis!inner(signal, confidence, atr:inputs_snapshot->indicators->atr14, close:inputs_snapshot->price->last_close, model, quant_score, final_score, technical:inputs_snapshot->computed_scores->technical_score, news:inputs_snapshot->computed_scores->news_score, mood:inputs_snapshot->computed_scores->market_mood, facts:inputs_snapshot->computed_scores->facts_score, raw_confidence:inputs_snapshot->computed_scores->raw_confidence, llm_adjustment:inputs_snapshot->computed_scores->llm_adjustment)',
      )
      .not('ret_5d', 'is', null)
      .order('analysis_id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    for (const row of (data ?? []) as any[]) {
      const analysis = Array.isArray(row.stock_analysis) ? row.stock_analysis[0] : row.stock_analysis;
      const ret5 = numberOrNull(row.ret_5d);
      const aspi5 = numberOrNull(row.aspi_ret_5d);
      const quant = numberOrNull(analysis?.quant_score);
      const final = numberOrNull(analysis?.final_score);
      const holdBand = holdBandPct(numberOrNull(analysis?.atr), numberOrNull(analysis?.close), 5);
      samples.push({
        // Calibrate the raw confidence (before any earlier adjustment), so adjustments do not stack up.
        confidence: numberOrNull(analysis?.raw_confidence) ?? numberOrNull(analysis?.confidence),
        hit5d: analysis?.signal ? gradeSignal(analysis.signal, ret5, aspi5, holdBand) : null,
        return5dPct: excessReturn(ret5, aspi5),
        technical: numberOrNull(analysis?.technical),
        news: numberOrNull(analysis?.news),
        mood: numberOrNull(analysis?.mood),
        facts: numberOrNull(analysis?.facts),
        quant,
        // The nudge the LLM asked for; older rows only have final - formula (they were applied at full size).
        llmAdjustment: numberOrNull(analysis?.llm_adjustment) ?? (quant !== null && final !== null ? final - quant : null),
        model: analysis?.model ?? null,
        holdBand,
      });
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return samples;
}

export async function refreshCalibration(db: SupabaseClient): Promise<Calibration> {
  const calibration = buildCalibration(await loadSamples(db));
  const row = {
    id: CALIBRATION_ID,
    weights: calibration.weights,
    confidence_map: calibration.confidenceMap,
    samples: calibration.samples,
    notes: calibration.notes,
    updated_at: new Date().toISOString(),
  };
  let { error } = await db.from('scoring_calibration').upsert({ ...row, nudge: calibration.nudge });
  // Before migration 0019 there is no nudge column: save the rest so weights and confidence still update.
  if (error && /nudge/i.test(error.message)) ({ error } = await db.from('scoring_calibration').upsert(row));
  throwIfWriteFailed(error, 'Saving scoring calibration');
  return calibration;
}

// The saved calibration, or the defaults (before the first evaluate run or migration 0014).
export async function loadCalibration(client: SupabaseClient): Promise<Calibration & { updatedAt: string | null }> {
  // select('*'): works before and after migration 0019 (the nudge column).
  const { data, error } = await client.from('scoring_calibration').select('*').eq('id', CALIBRATION_ID).maybeSingle();
  if (error || !data) return { weights: DEFAULT_WEIGHTS, confidenceMap: [], nudge: DEFAULT_NUDGE, samples: 0, notes: [], updatedAt: null };
  return {
    weights: withAllParts(data.weights ?? DEFAULT_WEIGHTS),
    confidenceMap: data.confidence_map ?? [],
    nudge: { ...DEFAULT_NUDGE, ...((data.nudge ?? {}) as Partial<NudgeCalibration>) },
    samples: Number(data.samples ?? 0),
    notes: data.notes ?? [],
    updatedAt: data.updated_at,
  };
}
