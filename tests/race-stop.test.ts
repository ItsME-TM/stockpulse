// Tests: the stock analysis job can cancel every AI call at once at its hard stop, and each call's time limit
// is a plain timer that is cleared when the call ends.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/llm/budget', () => ({ consumeBudget: async () => true }));
vi.mock('@/lib/llm/models', () => ({
  FREE_ROUTER: 'openrouter/free',
  loadModels: async () => ['a/model:free', 'b/model:free', 'c/model:free', 'openrouter/free'],
}));

import { askJsonRace, callSignal } from '@/lib/llm/openrouter';
import { Deadline, OutOfTimeError } from '@/lib/jobs/deadline';

// Accepts any JSON object, so these tests only check timing and cancelling.
const anyObject = { safeParse: (value: unknown) => ({ success: true as const, data: value }) } as never;

// A fake OpenRouter where no model ever answers; aborting a request rejects it like fetch does.
function silentOpenRouter() {
  const aborted: string[] = [];
  const fetchMock = vi.fn((_url: string, init: RequestInit) => {
    const model = JSON.parse(String(init.body)).model as string;
    return new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        aborted.push(model);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      });
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, aborted };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('askJsonRace with the job stop signal', () => {
  it('cancels every model in the race and reports out of time when the job stops', async () => {
    const { aborted } = silentOpenRouter();
    const stop = new AbortController();
    const race = askJsonRace('system', 'user', anyObject, new Deadline(60_000), { parallel: 3, signal: stop.signal });
    setTimeout(() => stop.abort(), 20);
    const startedAt = Date.now();
    await expect(race).rejects.toBeInstanceOf(OutOfTimeError);
    expect(Date.now() - startedAt).toBeLessThan(1_000); // no backup model is tried after the stop
    expect(aborted.sort()).toEqual(['a/model:free', 'b/model:free', 'c/model:free']);
  });

  it('asks no model at all when the job has already stopped', async () => {
    const { fetchMock } = silentOpenRouter();
    const stop = new AbortController();
    stop.abort();
    await expect(askJsonRace('system', 'user', anyObject, new Deadline(60_000), { signal: stop.signal })).rejects.toBeInstanceOf(OutOfTimeError);
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });
});

describe('callSignal', () => {
  it('fires after its time limit', async () => {
    const call = callSignal(10);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(call.signal.aborted).toBe(true);
    expect((call.signal.reason as Error).name).toBe('TimeoutError');
    call.done();
  });

  it('fires at once when the race is cancelled, and not later once done', async () => {
    const cancel = new AbortController();
    const first = callSignal(10_000, cancel.signal);
    cancel.abort();
    expect(first.signal.aborted).toBe(true);
    first.done();

    const second = callSignal(10);
    second.done(); // the call ended before its limit: the timer is cleared
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(second.signal.aborted).toBe(false);
  });
});
