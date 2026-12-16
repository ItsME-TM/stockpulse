// Tests: the AI batch jobs space out their 3-model races, and a late brief is worded for Telegram.
import { describe, expect, it } from 'vitest';
import { MIN_RACE_GAP_MS, msToWaitBeforeRace } from '@/lib/jobs/ai-pace';
import { lateBriefMessage } from '@/lib/notify/digest';

describe('msToWaitBeforeRace', () => {
  it('does not wait before the first race', () => {
    expect(msToWaitBeforeRace(null, 1_000, 200_000, 20_000)).toBe(0);
  });
  it('waits out the rest of the gap when the last race answered quickly', () => {
    expect(msToWaitBeforeRace(10_000, 13_000, 200_000, 20_000)).toBe(MIN_RACE_GAP_MS - 3_000);
  });
  it('does not wait when the last race took longer than the gap', () => {
    expect(msToWaitBeforeRace(10_000, 40_000, 200_000, 20_000)).toBe(0);
  });
  it('never waits so long that no useful race would fit', () => {
    expect(msToWaitBeforeRace(10_000, 11_000, 25_000, 20_000)).toBe(5_000);
    expect(msToWaitBeforeRace(10_000, 11_000, 15_000, 20_000)).toBe(0);
  });
});

describe('lateBriefMessage', () => {
  it('gives the date, mood, headline and summary, and says the digest went first', () => {
    const text = lateBriefMessage('2026-12-16', { headline: 'ASPI slips', summary: 'Banks fell.', mood: 'bearish' });
    expect(text).toContain('StockPulse market brief, 2026-12-16');
    expect(text).toContain('NEGATIVE');
    expect(text).toContain('ASPI slips');
    expect(text).toContain('Banks fell.');
    expect(text).toContain('after the evening digest');
  });
});

describe('msToWaitBeforeRace with waves of races', () => {
  it('doubles the gap when two races start together, keeping requests under ~20 a minute', () => {
    expect(msToWaitBeforeRace(10_000, 13_000, 200_000, 20_000, 2)).toBe(2 * MIN_RACE_GAP_MS - 3_000);
    // 2 races x 3 models = 6 requests per wave; at most 60 s / 18 s waves a minute -> 20 requests
    expect((60_000 / (2 * MIN_RACE_GAP_MS)) * 6).toBeLessThanOrEqual(20);
  });
});
