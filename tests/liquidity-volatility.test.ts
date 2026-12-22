// Tests: confidence cap for thinly traded stocks and the HOLD band from each stock's volatility.
import { describe, expect, it } from 'vitest';
import { confidence, confidenceCeiling, gradeSignal, holdBandPct, liquidityCap } from '@/lib/scoring/scores';
import { averageTurnoverRs } from '@/lib/scoring/stock-inputs';
import { gradeVsMarket, OutcomeRow } from '@/lib/scoring/accuracy';
import { confidenceDescription } from '@/lib/notify/explain';

describe('liquidity cap', () => {
  it('caps confidence for thin and light trading only', () => {
    expect(liquidityCap(500_000)).toBe(0.4);
    expect(liquidityCap(3_000_000)).toBe(0.55);
    expect(liquidityCap(20_000_000)).toBeNull();
    expect(liquidityCap(null)).toBeNull();
    const strong = confidence(90, 4, 10, 0);
    expect(strong).toBeGreaterThan(0.6);
    expect(confidence(90, 4, 10, 0, 500_000)).toBe(0.4);
    expect(confidence(90, 4, 10, 0, 50_000_000)).toBe(strong);
  });

  it('gives the ceiling that calibration must not lift confidence past', () => {
    expect(confidenceCeiling(10, 2_000_000)).toBe(0.55);
    expect(confidenceCeiling(1, 2_000_000)).toBe(0.5);
    expect(confidenceCeiling(10, 500_000)).toBe(0.4);
    expect(confidenceCeiling(10, 50_000_000)).toBe(1);
  });

  it('measures rupees traded per day from the last 20 sessions', () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({ close: 10, volume: index < 10 ? 1 : 1000 }));
    expect(averageTurnoverRs(rows)).toBe(10_000);
    expect(averageTurnoverRs([{ close: 10, volume: null }])).toBeNull();
  });

  it('explains the cap', () => {
    expect(confidenceDescription(0.4, 5, 800_000)).toMatch(/Rs 0\.8 m trades per day.*capped at 40%/);
    expect(confidenceDescription(0.7, 5, 50_000_000)).not.toMatch(/trades per day/);
  });
});

describe('HOLD band from volatility', () => {
  it('scales with the daily range and the horizon, within 2-10%', () => {
    expect(holdBandPct(3, 100, 5)).toBe(4); // 3% a day x sqrt(5) x 0.6
    expect(holdBandPct(3, 100, 20)).toBe(8);
    expect(holdBandPct(0.5, 100, 5)).toBe(2); // calm stock: floor
    expect(holdBandPct(10, 100, 20)).toBe(10); // jumpy stock: ceiling
    expect(holdBandPct(null, 100, 5)).toBe(3); // unknown: the old fixed 3%
  });

  it('grades HOLD with the band', () => {
    expect(gradeSignal('HOLD', 5, 1, holdBandPct(3, 100, 5))).toBe(true); // 4% beyond the ASPI, band 4%
    expect(gradeSignal('HOLD', 5, 1)).toBe(false); // fixed 3%
    expect(gradeSignal('BUY', 5, 1, 10)).toBe(true); // the band only affects HOLD
  });

  it('regrades rows with their own band', () => {
    const row: OutcomeRow = { signal: 'HOLD', confidence: null, model: null, symbol: 'A', ret_5d: 6, ret_20d: null, aspi_ret_5d: 0, hit_5d: null, hit_20d: null };
    expect(gradeVsMarket(row).hit_5d).toBe(false);
    expect(gradeVsMarket(row, 8).hit_5d).toBe(true);
  });
});
