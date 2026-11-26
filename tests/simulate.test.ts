// Tests: the "following the AI" replay.
import { describe, expect, it } from 'vitest';
import { simulateFollowingAi, simulationVerdict, turnover } from '@/lib/scoring/simulate';
import { TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';
import { formatAiTest } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';

const DATES = ['2026-11-02', '2026-11-03', '2026-11-04'];

describe('following the AI', () => {
  it('counts what changes hands', () => {
    expect(turnover([], [1, 2])).toBe(1); // buy everything
    expect(turnover([1, 2], [1, 2])).toBe(0);
    expect(turnover([1, 2], [1])).toBe(1); // sell half of 2, buy half more of 1
    expect(turnover([1], [])).toBe(1);
  });

  it('uses each evening signal only for the next day, with fees', () => {
    // Stock 1: BUY on day 1, then up 10% and 10%. Stock 2: HOLD, flat then down 20%.
    const result = simulateFollowingAi({
      signals: new Map([
        [1, [['2026-11-02', 'BUY']]],
        [2, [['2026-11-02', 'HOLD']]],
      ]),
      closes: new Map([
        [1, [['2026-11-02', 100], ['2026-11-03', 110], ['2026-11-04', 121]]],
        [2, [['2026-11-02', 50], ['2026-11-03', 50], ['2026-11-04', 40]]],
      ]),
      aspi: [['2026-11-02', 1000], ['2026-11-03', 1010], ['2026-11-04', 1020]],
      dates: DATES,
    })!;
    // Bought once (fee on 100% turnover), then held: 1.1 x (1 - fee) x 1.1
    expect(result.aiPct).toBeCloseTo((1.1 * (1 - TYPICAL_FEE_RATE) * 1.1 - 1) * 100, 6);
    // Both stocks equal weight: +5% then (10% - 20%) / 2 = -5%
    expect(result.allPct).toBeCloseTo((1.05 * 0.95 - 1) * 100, 6);
    expect(result.aspiPct).toBeCloseTo(2, 6);
    expect(result.daysInvestedPct).toBe(100);
    expect(result.feesPct).toBeCloseTo(TYPICAL_FEE_RATE * 100, 6);
    expect(simulationVerdict(result)).toContain('beat the ASPI');
    expect(simulationVerdict(result)).toContain('the signal added something');
  });

  it('does not see a signal before it was written', () => {
    // The BUY is written on the evening of 11-03, so the 11-02 -> 11-03 jump is missed.
    const result = simulateFollowingAi({
      signals: new Map([[1, [['2026-11-03', 'BUY']]]]),
      closes: new Map([[1, [['2026-11-02', 100], ['2026-11-03', 150], ['2026-11-04', 150]]]]),
      aspi: [['2026-11-02', 1000], ['2026-11-03', 1000], ['2026-11-04', 1000]],
      dates: DATES,
    })!;
    expect(result.points[1].aiPct).toBe(0); // in cash on day one
    expect(result.daysInvestedPct).toBe(50);
  });

  it('answers /aitest', () => {
    expect(COMMANDS.some((command) => command.name === 'aitest')).toBe(true);
    expect(formatAiTest(null)).toContain('Not enough signal history');
    expect(simulateFollowingAi({ signals: new Map(), closes: new Map(), aspi: [], dates: ['2026-11-02'] })).toBeNull();
  });
});
