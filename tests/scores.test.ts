// Tests: signal scores (news, technical, quant, final), confidence and hit checking.
import { describe, expect, it } from 'vitest';
import { confidence, finalScore, isHit, newsScore, quantScore, signalFromScore, technicalScore } from '@/lib/scoring/scores';

describe('signalFromScore', () => {
  it('maps thresholds from the plan', () => {
    expect(signalFromScore(50)).toBe('STRONG_BUY');
    expect(signalFromScore(20)).toBe('BUY');
    expect(signalFromScore(0)).toBe('HOLD');
    expect(signalFromScore(-20)).toBe('SELL');
    expect(signalFromScore(-50)).toBe('STRONG_SELL');
  });
});

describe('newsScore', () => {
  it('is zero with no news', () => {
    expect(newsScore([])).toEqual({ score: 0, coverage: 0 });
  });

  it('weights recent news more than old news', () => {
    const result = newsScore([
      { sentiment: 1, impact: 'medium', sourceWeight: 1, relevance: 1, ageDays: 0 },
      { sentiment: -1, impact: 'medium', sourceWeight: 1, relevance: 1, ageDays: 10 },
    ]);
    expect(result.score).toBeGreaterThan(0.5);
  });

  it('half-life is 5 days', () => {
    const fresh = newsScore([{ sentiment: 1, impact: 'medium', sourceWeight: 1, relevance: 1, ageDays: 0 }]);
    const old = newsScore([{ sentiment: 1, impact: 'medium', sourceWeight: 1, relevance: 1, ageDays: 5 }]);
    expect(old.coverage).toBeCloseTo(fresh.coverage / 2);
  });
});

describe('quant and final score', () => {
  it('uses the 40/30/15/15 mix', () => {
    expect(quantScore(100, 1, 1, undefined, 1)).toBe(100);
    expect(quantScore(100, 1, 1)).toBeCloseTo(85); // no company facts
    expect(quantScore(40, 0, 0)).toBeCloseTo(16);
  });

  it('bounds the LLM adjustment to +-15 and the total to +-100', () => {
    expect(finalScore(10, 99)).toBe(25);
    expect(finalScore(10, -99)).toBe(-5);
    expect(finalScore(95, 15)).toBe(100);
  });
});

describe('technicalScore', () => {
  it('is bullish when price is above both averages with positive momentum', () => {
    const score = technicalScore({
      close: 110, sma20: 105, sma50: 100, rsi14: 60, macd: 1, macdSignal: 0.5, volRatio20d: 2, stockReturn20d: 8, aspiReturn20d: 2,
    });
    expect(score).toBeGreaterThan(40);
  });

  it('is bearish when price is below both averages', () => {
    const score = technicalScore({
      close: 90, sma20: 95, sma50: 100, rsi14: 40, macd: -1, macdSignal: 0, volRatio20d: 1, stockReturn20d: -8, aspiReturn20d: 0,
    });
    expect(score).toBeLessThan(-30);
  });
});

describe('confidence', () => {
  it('is capped at 0.5 when fewer than 2 articles in 14 days', () => {
    expect(confidence(90, 5, 1, 0)).toBeLessThanOrEqual(0.5);
  });

  it('is higher for stronger scores', () => {
    expect(confidence(60, 3, 5, 0)).toBeGreaterThan(confidence(5, 3, 5, 0));
  });
});

describe('isHit', () => {
  it('checks direction', () => {
    expect(isHit('BUY', 2)).toBe(true);
    expect(isHit('BUY', -2)).toBe(false);
    expect(isHit('SELL', -1)).toBe(true);
    expect(isHit('HOLD', 1)).toBe(true);
    expect(isHit('BUY', null)).toBeNull();
  });
});
