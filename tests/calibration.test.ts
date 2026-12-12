import { describe, expect, it } from 'vitest';
import { buildCalibration, calibrateConfidence, CalibrationSample, confidenceBuckets, DEFAULT_WEIGHTS, learnWeights } from '@/lib/scoring/calibration';
import { quantScore } from '@/lib/scoring/scores';
import { scoreParts } from '@/lib/notify/explain';

// Deterministic "noise" so the tests do not depend on Math.random.
function wobble(index: number): number {
  return Math.sin(index * 12.9898) * 0.5;
}

function samples(count: number, build: (index: number) => Partial<CalibrationSample>): CalibrationSample[] {
  return Array.from({ length: count }, (_, index) => ({ confidence: 0.5, hit5d: true, return5dPct: 0, technical: 0, news: 0, mood: 0, ...build(index) }));
}

describe('learned weights', () => {
  it('keeps the defaults with too few signals', () => {
    expect(learnWeights(samples(10, () => ({})))).toEqual(DEFAULT_WEIGHTS);
  });

  it('moves weight toward the part that predicted returns, within bounds', () => {
    // News tracks the 5-day return; the chart score is unrelated.
    const data = samples(400, (index) => {
      const news = wobble(index);
      return { news, technical: wobble(index + 1000) * 100, mood: wobble(index + 2000), return5dPct: news * 4 };
    });
    const weights = learnWeights(data);
    expect(weights.news).toBeGreaterThan(DEFAULT_WEIGHTS.news);
    expect(weights.news).toBeLessThanOrEqual(0.6);
    expect(Math.min(weights.technical, weights.market)).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(weights.technical + weights.news + weights.market + weights.facts).toBeCloseTo(1, 9);
    expect(weights.facts).toBeCloseTo(DEFAULT_WEIGHTS.facts, 1); // not recorded on these signals: stays near its default
  });

  it('uses the weights in the score and in the explanation', () => {
    const weights = { technical: 0.3, news: 0.5, market: 0.2, facts: 0 };
    expect(quantScore(50, 0.4, 0, weights)).toBeCloseTo(0.3 * 50 + 0.5 * 40, 9);
    expect(quantScore(50, 0.4, 0)).toBeCloseTo(0.4 * 50 + 0.3 * 40, 9); // defaults
    expect(quantScore(0, 0, 0, undefined, 0.5)).toBeCloseTo(0.15 * 50, 9); // company facts
    const parts = scoreParts({ computed_scores: { technical_score: 50, news_score: 0.4, market_mood: 0, weights } }, 35, 35);
    expect(parts.map((part) => part.points)).toEqual([15, 20, 0]);
  });
});

describe('confidence calibration', () => {
  // Signals shown at about 70% sure were right only half the time.
  const overconfident = samples(100, (index) => ({ confidence: 0.7, hit5d: index % 2 === 0 }));

  it('measures each confidence band', () => {
    const [bucket] = confidenceBuckets(overconfident);
    expect(bucket).toMatchObject({ from: 0.6, to: 0.8, cases: 100 });
    expect(bucket.actual).toBe(0.5);
  });

  it('pulls new confidence toward what actually happened', () => {
    const buckets = confidenceBuckets(overconfident);
    // 100 cases -> trust 100 / 150: 0.7 + (0.5 - 0.7) x 0.667 = 0.567
    expect(calibrateConfidence(0.7, buckets)).toBe(0.57);
    expect(calibrateConfidence(0.3, buckets)).toBe(0.3); // no data for that band
  });

  it('explains what it changed', () => {
    const calibration = buildCalibration(overconfident);
    expect(calibration.notes.some((note) => note.includes('too sure'))).toBe(true);
    expect(buildCalibration(samples(5, () => ({}))).notes[0]).toContain('default weights are used');
  });
});
