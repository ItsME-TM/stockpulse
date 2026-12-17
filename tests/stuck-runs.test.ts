// Tests: a run that Vercel's time limit stopped is marked failed the next time any job starts, instead of staying "running".
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const calls: { table: string; op: string; args: unknown[] }[] = [];

function chain(table: string) {
  const builder: Record<string, unknown> = {};
  const record = (op: string) => (...args: unknown[]) => {
    calls.push({ table, op, args });
    return builder;
  };
  for (const op of ['update', 'insert', 'select', 'eq', 'lt']) builder[op] = record(op);
  builder.single = async () => ({ data: { id: 7 } });
  builder.then = (resolve: (value: unknown) => void) => resolve({ data: null, error: null });
  return builder;
}

vi.mock('@/lib/db/server', () => ({ getServiceClient: () => ({ from: (table: string) => chain(table) }) }));

import { createJobRoute, STOPPED_RUN_MINUTES, STOPPED_RUN_NOTE } from '@/lib/jobs/runner';

describe('runs stopped by the time limit', () => {
  beforeEach(() => {
    calls.length = 0;
    process.env.CRON_SECRET = 'test-secret';
  });

  it('marks runs still "running" after 10 minutes as failed before a job starts', async () => {
    const route = createJobRoute('scrape-news', async () => ({ processed: 3 }));
    const before = Date.now();
    const response = await route(new NextRequest('https://example.test/api/jobs/scrape-news', { headers: { 'x-cron-secret': 'test-secret' } }));
    expect(response.status).toBe(200);

    const updateIndex = calls.findIndex((call) => call.op === 'update');
    const insertIndex = calls.findIndex((call) => call.op === 'insert');
    expect(updateIndex).toBeGreaterThanOrEqual(0);
    expect(updateIndex).toBeLessThan(insertIndex); // cleaned up before this run is logged
    expect(calls[updateIndex].args[0]).toMatchObject({ status: 'error', error: STOPPED_RUN_NOTE });
    expect(calls[updateIndex + 1]).toMatchObject({ op: 'eq', args: ['status', 'running'] });
    const cutoff = Date.parse(calls[updateIndex + 2].args[1] as string);
    expect(calls[updateIndex + 2].args[0]).toBe('started_at');
    expect(before - cutoff).toBeGreaterThanOrEqual(STOPPED_RUN_MINUTES * 60_000 - 1000);
    expect(STOPPED_RUN_MINUTES * 60).toBeGreaterThan(300); // longer than the longest job limit, so live runs are never touched
  });
});
