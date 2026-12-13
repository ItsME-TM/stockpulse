// Tests: BUY / SELL levels learned from past results, and their use in signals and explanations.
import { describe, expect, it } from 'vitest';
import { CalibrationSample, learnThresholds } from '@/lib/scoring/calibration';
import { DEFAULT_THRESHOLDS, readThresholds, signalFromScore } from '@/lib/scoring/scores';
import { zoneDescription } from '@/lib/notify/explain';

function sample(final: number, excess: number): CalibrationSample {
  return { confidence: 0.5, hit5d: null, return5dPct: excess, technical: 0, news: 0, mood: 0, final };
}

// Buy-side signals at scores 10..49; only those at 30+ beat the market (sell side mirrors it).
function data(perScore: number): CalibrationSample[] {
  const rows: CalibrationSample[] = [];
  for (let score = 10; score < 50; score += 1) {
    for (let index = 0; index < perScore; index += 1) {
      const works = score >= 30 || (score + index) % 3 === 0; // below 30: right a third of the time
      rows.push(sample(score, works ? 1 : -1));
      rows.push(sample(-score, works ? -1 : 1));
    }
  }
  return rows;
}

describe('learned signal levels', () => {
  it('keeps the defaults without enough data', () => {
    expect(learnThresholds(data(0))).toMatchObject(DEFAULT_THRESHOLDS);
    expect(learnThresholds([sample(25, 1), sample(30, 2)])).toMatchObject(DEFAULT_THRESHOLDS);
  });

  it('raises the level to where past signals beat the market, pulled toward 20 by trust', () => {
    const few = learnThresholds(data(3)); // 120 cases a side: trusted 37%
    const many = learnThresholds(data(20)); // 800 cases a side: trusted 80%
    expect(few.buy).toBeGreaterThan(20);
    expect(many.buy).toBeGreaterThan(few.buy);
    expect(many.buy).toBeLessThanOrEqual(30);
    expect(many.strongBuy).toBe(many.buy + 30);
    expect(many.sell).toBe(many.buy); // mirrored data
    expect(many.buyHitRate).toBeGreaterThan(0.5);
  });

  it('lowers the level when weak signals already work', () => {
    const rows: CalibrationSample[] = [];
    for (let score = 10; score < 50; score += 1) for (let index = 0; index < 20; index += 1) rows.push(sample(score, 1));
    expect(learnThresholds(rows).buy).toBeLessThan(20);
    expect(learnThresholds(rows).buy).toBeGreaterThanOrEqual(10);
  });

  it('uses the levels for signals and explanations', () => {
    const levels = { buy: 28, strongBuy: 58, sell: 15, strongSell: 45 };
    expect(signalFromScore(25, levels)).toBe('HOLD');
    expect(signalFromScore(25)).toBe('BUY');
    expect(signalFromScore(-16, levels)).toBe('SELL');
    expect(zoneDescription(25, levels)).toContain('3 more points to become BUY');
    expect(readThresholds({ buy: 'x' })).toEqual(DEFAULT_THRESHOLDS);
    expect(readThresholds({ ...levels, buyCases: 3 })).toMatchObject(levels);
  });
});
