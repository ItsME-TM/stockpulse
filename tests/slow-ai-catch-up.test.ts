// Tests: slow free AI models no longer show up as a crash or a silent "ok", and the evening catch-up pass helpers.
import { describe, expect, it } from 'vitest';
import { finishedStatus } from '@/lib/jobs/status';
import { noSignalFirst, postCloseStartIso } from '@/lib/jobs/catch-up';
import { checkHealth, HealthInput, PRICES_READY_MINUTES } from '@/lib/health/health';

describe('finishedStatus', () => {
  it('is ok when work was done or nothing is left', () => {
    expect(finishedStatus({ processed: 3, remaining: 19 })).toBe('ok');
    expect(finishedStatus({ processed: 0, remaining: 0 })).toBe('ok');
    expect(finishedStatus({ processed: 0 })).toBe('ok');
  });

  it('is incomplete when nothing was done but work is left', () => {
    expect(finishedStatus({ processed: 0, remaining: 22 })).toBe('incomplete');
  });
});

describe('postCloseStartIso', () => {
  it('is 14:30 Sri Lanka time, in UTC', () => {
    expect(postCloseStartIso('2026-12-16')).toBe('2026-12-16T09:00:00.000Z');
  });
});

describe('noSignalFirst', () => {
  it('puts stocks with no signal today before those with a quant-only one, keeping order', () => {
    const pending = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    expect(noSignalFirst(pending, new Set([1, 3])).map((stock) => stock.id)).toEqual([2, 4, 1, 3]);
    expect(noSignalFirst(pending, new Set()).map((stock) => stock.id)).toEqual([1, 2, 3, 4]);
  });
});

describe('health check and incomplete runs', () => {
  const input: HealthInput = {
    today: '2026-12-16',
    minutesOfDay: PRICES_READY_MINUTES + 60,
    nowMs: Date.parse('2026-12-16T12:00:00Z'),
    holidays: new Set(),
    latestPriceDate: '2026-12-16',
    runs: [],
    llmUsed: 100,
    llmBudget: 600,
    newestNewsAt: '2026-12-16T10:00:00Z',
  };

  it('reports a job whose newest run ran out of time with nothing done', () => {
    const report = checkHealth({
      ...input,
      runs: [{ job: 'market-brief', status: 'incomplete', startedAt: '2026-12-16T09:56:43Z', error: 'job time limit reached; the next run continues' }],
    });
    expect(report.problems).toContain('The market-brief job ran out of time at 15:26 with nothing done (usually slow free AI); its work waits for the next run.');
  });

  it('is fine once the catch-up run succeeds', () => {
    const report = checkHealth({
      ...input,
      runs: [
        { job: 'market-brief', status: 'incomplete', startedAt: '2026-12-16T09:56:43Z', error: 'job time limit reached' },
        { job: 'market-brief', status: 'ok', startedAt: '2026-12-16T10:20:00Z', error: null },
      ],
    });
    expect(report.problems.some((problem) => problem.includes('market-brief'))).toBe(false);
  });
});
