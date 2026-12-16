// Tests: the market brief asks several free models at once and keeps the first valid answer.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/llm/budget', () => ({ consumeBudget: async () => true }));
vi.mock('@/lib/llm/models', () => ({
  FREE_ROUTER: 'openrouter/free',
  loadModels: async () => ['slow/model:free', 'fast/model:free', 'broken/model:free', 'openrouter/free'],
}));

import { askJsonRace, firstSuccess } from '@/lib/llm/openrouter';
import { Deadline } from '@/lib/jobs/deadline';
import { marketBriefSchema } from '@/lib/llm/schemas';

const BRIEF = { headline: 'ASPI up', summary: 'Shares rose.', mood: 'bullish', drivers: [], sectors_to_watch: [] };

function reply(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

// A fake OpenRouter: each model answers after its own delay; aborting a request rejects it like fetch does.
function fakeOpenRouter(plan: Record<string, { delayMs: number; content: string; status?: number }>) {
  const aborted: string[] = [];
  const fetchMock = vi.fn((_url: string, init: RequestInit) => {
    const model = JSON.parse(String(init.body)).model as string;
    const step = plan[model];
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(step.status ? new Response('busy', { status: step.status }) : reply(step.content)), step.delayMs);
      init.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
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

describe('firstSuccess', () => {
  it('resolves with the first success and collects failures', async () => {
    const errors: string[] = [];
    const value = await firstSuccess([Promise.reject(new Error('a failed')), new Promise((resolve) => setTimeout(() => resolve('b'), 5))], errors);
    expect(value).toBe('b');
    expect(errors).toEqual(['a failed']);
  });

  it('resolves with null when everything fails', async () => {
    const errors: string[] = [];
    expect(await firstSuccess([Promise.reject(new Error('x')), Promise.reject(new Error('y'))], errors)).toBeNull();
    expect(errors.sort()).toEqual(['x', 'y']);
  });
});

describe('askJsonRace', () => {
  it('keeps the fastest valid answer and cancels the slow model', async () => {
    const { fetchMock, aborted } = fakeOpenRouter({
      'slow/model:free': { delayMs: 500, content: JSON.stringify(BRIEF) },
      'fast/model:free': { delayMs: 10, content: JSON.stringify({ ...BRIEF, headline: 'fast' }) },
      'broken/model:free': { delayMs: 5, content: 'not json' },
    });
    const result = await askJsonRace('system', 'user', marketBriefSchema, new Deadline(30_000), { parallel: 3 });
    expect(result.data.headline).toBe('fast');
    expect(result.model).toBe('fast/model:free');
    expect(fetchMock).toHaveBeenCalledTimes(3); // all three asked at once
    expect(aborted).toContain('slow/model:free');
  });

  it('falls back to the next model when every model in the race fails', async () => {
    fakeOpenRouter({
      'slow/model:free': { delayMs: 5, content: 'nope' },
      'fast/model:free': { delayMs: 5, content: '{"headline": 1}' },
      'openrouter/free': { delayMs: 5, content: JSON.stringify({ ...BRIEF, headline: 'router' }) },
    });
    const result = await askJsonRace('system', 'user', marketBriefSchema, new Deadline(30_000), { parallel: 2 });
    expect(result.data.headline).toBe('router');
  });
});

describe('askJsonRace model choice', () => {
  it('passes the learned prefer/avoid choice to the model list', async () => {
    const models = await import('@/lib/llm/models');
    const spy = vi.spyOn(models, 'loadModels');
    fakeOpenRouter({
      'slow/model:free': { delayMs: 5, content: JSON.stringify(BRIEF) },
      'fast/model:free': { delayMs: 5, content: JSON.stringify(BRIEF) },
      'broken/model:free': { delayMs: 5, content: JSON.stringify(BRIEF) },
      'openrouter/free': { delayMs: 5, content: JSON.stringify(BRIEF) },
    });
    const choice = { prefer: ['fast/model:free'], avoid: ['broken/model:free'] };
    await askJsonRace('sys', 'user', marketBriefSchema, new Deadline(60_000), { choice });
    expect(spy).toHaveBeenCalledWith(choice);
  });
});
