// Tests: grading signals against the ASPI, and learning how much to trust the AI nudge (per model).
import { describe, expect, it } from 'vitest';
import { excessReturn, finalScore, gradeSignal, MAX_SCALED_ADJUSTMENT } from '@/lib/scoring/scores';
import { gradeVsMarket, OutcomeRow } from '@/lib/scoring/accuracy';
import { CalibrationSample, DEFAULT_NUDGE, learnNudge, MIN_SAMPLES, nudgeScale, scaleForModel } from '@/lib/scoring/calibration';
import { CatalogModel, FREE_ROUTER, pickFreeModels } from '@/lib/llm/models';
import { answeringModel } from '@/lib/llm/openrouter';

describe('grading against the market', () => {
  it('uses the return beyond the ASPI', () => {
    expect(excessReturn(4, 5)).toBe(-1);
    expect(excessReturn(4, null)).toBe(4); // no ASPI figure: raw return
    expect(excessReturn(null, 1)).toBeNull();
  });

  it('a BUY that rose less than the market is a miss', () => {
    expect(gradeSignal('BUY', 2, 4)).toBe(false);
    expect(gradeSignal('BUY', -1, -3)).toBe(true); // fell, but less than the market
    expect(gradeSignal('SELL', 1, 3)).toBe(true);
    expect(gradeSignal('HOLD', 6, 4)).toBe(true); // within 3% of the ASPI
    expect(gradeSignal('HOLD', 6, 0)).toBe(false);
  });

  it('regrades old raw-graded rows', () => {
    const row: OutcomeRow = { signal: 'BUY', confidence: null, model: null, symbol: 'A', ret_5d: 2, ret_20d: null, aspi_ret_5d: 5, hit_5d: true, hit_20d: null };
    expect(gradeVsMarket(row).hit_5d).toBe(false);
    expect(gradeVsMarket({ ...row, ret_5d: null, hit_5d: null }).hit_5d).toBeNull();
  });
});

function wobble(index: number): number {
  return Math.sin(index * 12.9898) * 0.5;
}

type Kind = 'good' | 'noisy' | 'wrong';

// quant near 0 so the nudge decides the signal. good: nudges toward the excess return; noisy: unrelated; wrong: the opposite way.
function nudgeSamples(count: number, model: string, kind: Kind | boolean, offset = 0): CalibrationSample[] {
  const how: Kind = kind === true ? 'good' : kind === false ? 'noisy' : kind;
  return Array.from({ length: count }, (_, index) => {
    const excess = wobble(index + offset) * 10;
    const adjustment = how === 'good' ? Math.sign(excess) * 15 : how === 'wrong' ? -Math.sign(excess) * 15 : (((index * 37) % 11) - 5) * 3;
    return { confidence: 0.5, hit5d: null, return5dPct: excess, technical: 0, news: 0, mood: 0, quant: 10, llmAdjustment: adjustment, model };
  });
}

describe('AI nudge calibration', () => {
  it('stays at full size until there are enough cases', () => {
    expect(nudgeScale(-0.5, MIN_SAMPLES - 1)).toBe(1);
    expect(learnNudge([])).toEqual(DEFAULT_NUDGE);
  });

  it('shrinks a noisy nudge and keeps a useful one', () => {
    expect(nudgeScale(0, 300)).toBeLessThan(0.5);
    expect(nudgeScale(0.2, 300)).toBeGreaterThan(1);
    expect(nudgeScale(0.2, 300)).toBeLessThanOrEqual(1.5);
  });

  it('ranks models by how much their nudge helped and skips one that hurt', () => {
    const nudge = learnNudge([
      ...nudgeSamples(120, 'good/model', 'good'),
      ...nudgeSamples(120, 'noisy/model', 'noisy', 777),
      ...nudgeSamples(80, 'wrong/model', 'wrong', 333),
      ...nudgeSamples(10, 'new/model', 'good'),
    ]);
    expect(nudge.cases).toBe(330);
    expect(nudge.models[0].model).toBe('good/model');
    expect(nudge.models[0].finalHitRate).toBeGreaterThan(nudge.models[0].formulaHitRate);
    expect(nudge.preferredModels).toEqual(['good/model']);
    expect(nudge.avoidModels).toEqual(['wrong/model']);
    expect(scaleForModel(nudge, 'good/model')).toBeGreaterThan(1);
    expect(scaleForModel(nudge, 'noisy/model')).toBeLessThan(1);
    expect(scaleForModel(nudge, 'wrong/model')).toBeLessThan(0.6); // 80 cases: trusted 44%, so 1 -> 0.56
    expect(scaleForModel(nudge, 'new/model')).toBe(nudge.scale); // too few cases: overall scale
  });

  it('ignores quant-only rows and rows without a nudge', () => {
    const rows = nudgeSamples(5, 'quant-only', true).concat(nudgeSamples(5, 'm', true).map((row) => ({ ...row, llmAdjustment: null })));
    expect(learnNudge(rows).cases).toBe(0);
  });

  it('lets a grown nudge go past 15, within the wider bound', () => {
    expect(finalScore(0, 20, MAX_SCALED_ADJUSTMENT)).toBe(20);
    expect(finalScore(0, 99, MAX_SCALED_ADJUSTMENT)).toBe(22.5);
    expect(finalScore(0, 20)).toBe(15); // default bound unchanged
  });
});

describe('model choice from past results', () => {
  const model = (id: string, created: number): CatalogModel => ({
    id,
    created,
    context_length: 32_000,
    pricing: { prompt: '0', completion: '0' },
    supported_parameters: ['response_format'],
  });
  const catalog = [model('a/new-70b:free', 3), model('b/mid-70b:free', 2), model('c/old-70b:free', 1), model('d/older-70b:free', 0)];

  it('tries learned good models first and skips learned bad ones', () => {
    const picked = pickFreeModels(catalog, [], { prefer: ['c/old-70b:free'], avoid: ['a/new-70b:free'] });
    expect(picked).toEqual(['c/old-70b:free', 'b/mid-70b:free', 'd/older-70b:free', FREE_ROUTER]);
  });

  it('keeps OPENROUTER_MODELS first even if avoided', () => {
    expect(pickFreeModels(catalog, ['a/new-70b:free'], { avoid: ['a/new-70b:free'] })[0]).toBe('a/new-70b:free');
  });

  it('records the model the free router picked', () => {
    expect(answeringModel(FREE_ROUTER, 'x/y:free')).toBe('x/y:free');
    expect(answeringModel('a/b:free', 'a/b')).toBe('a/b:free');
    expect(answeringModel(FREE_ROUTER, undefined)).toBe(FREE_ROUTER);
  });
});
