// Tests: the daily check that picks three working free models, and how the AI calls use them.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/llm/budget', () => ({ consumeBudget: async () => true }));

import { Deadline } from '@/lib/jobs/deadline';
import { checkModels, chooseModels, testModel } from '@/lib/llm/model-check';
import { CatalogModel, FREE_ROUTER, pickCandidates, pickFreeModels, pickWithSaved } from '@/lib/llm/models';
import { readSavedModels } from '@/lib/llm/saved-models';

function model(id: string, created = 0): CatalogModel {
  return { id, created, context_length: 100_000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format'] };
}

const catalog = [model('a/one:free', 5), model('~a/latest:free', 9), model('b/two:free', 4), model('c/three:free', 3), model('d/four:free', 2)];

function test(id: string, ok: boolean, ms: number) {
  return { model: id, ok, ms, error: ok ? null : 'busy' };
}

function summary(articleId: string) {
  return { article_id: articleId, summary: 'x', scope: 'market', sentiment: 0, impact: 'low', horizon: 'short' };
}

function stubReply(content: string, status = 200) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status })));
}

afterEach(() => vi.unstubAllGlobals());

describe('model names', () => {
  it('never uses a "~...-latest" second name, so three models are three different ones', () => {
    expect(pickFreeModels(catalog)).toEqual(['a/one:free', 'b/two:free', 'c/three:free', FREE_ROUTER]);
    expect(pickCandidates(catalog, [], 8)).toEqual(['a/one:free', 'b/two:free', 'c/three:free', 'd/four:free']);
  });

  it('tests the models you named first, only while they are free', () => {
    expect(pickCandidates(catalog, ['gone/x:free', 'd/four:free'], 2)).toEqual(['d/four:free', 'a/one:free']);
  });
});

describe('chooseModels', () => {
  it('keeps the fastest three that passed, small models last', () => {
    const tests = [test('a/one:free', false, 100), test('b/tiny-2b:free', true, 500), test('c/slow:free', true, 9000), test('d/fast:free', true, 2000), test('e/mid:free', true, 4000)];
    expect(chooseModels(tests)).toEqual(['d/fast:free', 'e/mid:free', 'c/slow:free']);
    expect(chooseModels(tests.slice(0, 3))).toEqual(['c/slow:free', 'b/tiny-2b:free']);
  });
});

describe('testModel', () => {
  it('passes a model that answers for every article', async () => {
    stubReply(JSON.stringify({ results: [summary('test-1'), summary('test-2')] }));
    expect(await testModel('a/one:free', new Deadline())).toMatchObject({ ok: true, error: null });
  });

  it('fails one that leaves an article out or writes something else', async () => {
    stubReply(JSON.stringify({ results: [summary('test-1')] }));
    expect(await testModel('a/one:free', new Deadline())).toMatchObject({ ok: false, error: 'left out 1 of 2 articles' });
    stubReply('Sorry, I cannot help.');
    expect((await testModel('a/one:free', new Deadline())).ok).toBe(false);
  });

  it('fails a busy model without throwing', async () => {
    stubReply('', 429);
    expect(await testModel('a/one:free', new Deadline())).toMatchObject({ ok: false, error: 'a/one:free -> 429' });
  });
});

describe('pickWithSaved', () => {
  it('uses the tested models first', () => {
    expect(pickWithSaved(catalog, { models: ['d/four:free', 'c/three:free', 'b/two:free'], recent: ['a/one:free'] })).toEqual(['d/four:free', 'c/three:free', 'b/two:free', FREE_ROUTER]);
  });

  it('fills empty places with models that worked in the last days, never with untested ones', () => {
    expect(pickWithSaved(catalog, { models: ['d/four:free'], recent: ['b/two:free'] }, { prefer: ['a/one:free'] })).toEqual(['d/four:free', 'b/two:free', FREE_ROUTER]);
  });

  it('drops models that stopped being free or whose past nudges hurt', () => {
    expect(pickWithSaved(catalog, { models: ['gone/x:free', 'd/four:free', 'c/three:free'], recent: [] }, { avoid: ['d/four:free'] })).toEqual(['c/three:free', FREE_ROUTER]);
  });

  it('goes back to the ranked list when nothing tested is left', () => {
    expect(pickWithSaved(catalog, { models: ['gone/x:free'], recent: [] })).toEqual(['a/one:free', 'b/two:free', 'c/three:free', FREE_ROUTER]);
  });
});

describe('readSavedModels', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  const failed = (id: string, last_ok: string | null) => ({ ...test(id, false, 1), last_ok });

  it('keeps failed models that passed in the last 3 days, newest first', () => {
    const tests = [failed('a:free', '2026-12-22T10:00:00Z'), failed('b:free', '2026-12-24T02:00:00Z'), failed('c:free', '2026-12-20T10:00:00Z'), failed('d:free', null)];
    expect(readSavedModels(['x:free'], tests, now)).toEqual({ models: ['x:free'], recent: ['b:free', 'a:free'] });
  });

  it('is null when no model is usable', () => {
    expect(readSavedModels([], [failed('d:free', null)], now)).toBeNull();
  });
});

describe('checkModels', () => {
  const many = Array.from({ length: 20 }, (_, i) => model(`m/${String(i).padStart(2, '0')}:free`, 100 - i));

  // Only the models in `working` answer; the others are not found (404, so the test doesn't wait like it does on 429).
  function stubOpenRouter(working: string[]) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: many }));
      const id = JSON.parse(String(init?.body)).model as string;
      asked.push(id);
      if (!working.includes(id)) return new Response('no', { status: 404 });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results: [summary('test-1'), summary('test-2')] }) } }] }));
    }));
    return asked;
  }

  it('stops after the first 8 when three passed', async () => {
    const asked = stubOpenRouter(['m/00:free', 'm/01:free', 'm/02:free']);
    const { models } = await checkModels(new Deadline(110_000), new Map(), async () => {});
    expect(asked).toHaveLength(8);
    expect([...models].sort()).toEqual(['m/00:free', 'm/01:free', 'm/02:free']);
  });

  it('tests 8 more when too few passed, and remembers when a failed one last worked', async () => {
    const asked = stubOpenRouter(['m/09:free']);
    const waits: number[] = [];
    const { models, tests } = await checkModels(new Deadline(110_000), new Map([['m/00:free', '2026-12-23T02:00:00Z']]), async (ms) => void waits.push(ms));
    expect(asked).toHaveLength(16);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(40_000);
    expect(models).toEqual(['m/09:free']);
    expect(tests.find((item) => item.model === 'm/00:free')?.last_ok).toBe('2026-12-23T02:00:00Z');
    expect(tests.find((item) => item.model === 'm/09:free')?.last_ok).toBeTruthy();
  });
});
