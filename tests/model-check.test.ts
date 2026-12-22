// Tests: the daily check that picks three working free models, and how the AI calls use them.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/llm/budget', () => ({ consumeBudget: async () => true }));

import { Deadline } from '@/lib/jobs/deadline';
import { chooseModels, testModel } from '@/lib/llm/model-check';
import { CatalogModel, FREE_ROUTER, pickCandidates, pickFreeModels, pickWithSaved } from '@/lib/llm/models';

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
    expect(pickWithSaved(catalog, { models: ['d/four:free', 'c/three:free', 'b/two:free'], failed: ['a/one:free'] })).toEqual(['d/four:free', 'c/three:free', 'b/two:free', FREE_ROUTER]);
  });

  it('drops a tested model that stopped being free and never fills in one that failed', () => {
    expect(pickWithSaved(catalog, { models: ['gone/x:free', 'd/four:free'], failed: ['a/one:free'] }, { prefer: ['a/one:free'] })).toEqual(['d/four:free', 'b/two:free', 'c/three:free', FREE_ROUTER]);
  });

  it('still leaves out models whose past nudges hurt', () => {
    expect(pickWithSaved(catalog, { models: ['d/four:free', 'c/three:free'], failed: [] }, { avoid: ['d/four:free'] })[0]).toBe('c/three:free');
  });
});
