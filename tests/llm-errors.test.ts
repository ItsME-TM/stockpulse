// Tests for the LLM layer: error messages name the failed model, and free models are picked from OpenRouter's live list.
import { describe, expect, it } from 'vitest';
import { fetchErrorMessage } from '@/lib/llm/openrouter';
import { CatalogModel, FREE_ROUTER, fallbackModels, isFree, pickFreeModels, sizeInBillions } from '@/lib/llm/models';

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe('fetchErrorMessage', () => {
  it('names the model on a timeout', () => {
    const error = namedError('TimeoutError', 'The operation was aborted due to timeout');
    expect(fetchErrorMessage('some/model:free', error, 40_000)).toBe('some/model:free -> timed out after 40s');
  });

  it('treats an abort like a timeout', () => {
    expect(fetchErrorMessage('m', namedError('AbortError', 'aborted'), 25_500)).toBe('m -> timed out after 26s');
  });

  it('keeps the message of a network error', () => {
    expect(fetchErrorMessage('m', new TypeError('fetch failed'), 40_000)).toBe('m -> fetch failed');
  });
});

const FREE = { prompt: '0', completion: '0' };
const JSON_PARAMS = ['temperature', 'response_format'];

function model(id: string, extra: Partial<CatalogModel> = {}): CatalogModel {
  return { id, created: 100, context_length: 128_000, pricing: FREE, supported_parameters: JSON_PARAMS, ...extra };
}

describe('pickFreeModels', () => {
  it('keeps only models that are free right now and ends with the free router', () => {
    const catalog = [model('paid/big', { pricing: { prompt: '0.000001', completion: '0.000002' } }), model('free/big-70b:free')];
    expect(pickFreeModels(catalog)).toEqual(['free/big-70b:free', FREE_ROUTER]);
  });

  it('drops a preferred model that is no longer free (the Llama case)', () => {
    const catalog = [model('meta-llama/llama-3.3-70b-instruct', { pricing: { prompt: '0.0000001', completion: '0.0000003' } }), model('other/model:free')];
    const picked = pickFreeModels(catalog, ['meta-llama/llama-3.3-70b-instruct:free']);
    expect(picked).not.toContain('meta-llama/llama-3.3-70b-instruct:free');
    expect(picked).toEqual(['other/model:free', FREE_ROUTER]);
  });

  it('puts preferred models that are still free first', () => {
    const catalog = [model('new/model:free', { created: 999 }), model('liked/model:free', { created: 1 })];
    expect(pickFreeModels(catalog, ['liked/model:free'])[0]).toBe('liked/model:free');
  });

  it('ranks JSON support, then size, then non-thinking, then newest', () => {
    const catalog = [
      model('tiny/gemma-3-4b:free', { created: 900 }),
      model('no-json/big:free', { created: 950, supported_parameters: ['temperature'] }),
      model('thinker/r1-70b:free', { created: 990, supported_parameters: [...JSON_PARAMS, 'reasoning'] }),
      model('old/chat-70b:free', { created: 10 }),
      model('new/chat:free', { created: 500 }),
    ];
    expect(pickFreeModels(catalog)).toEqual(['new/chat:free', 'old/chat-70b:free', 'thinker/r1-70b:free', FREE_ROUTER]);
  });

  it('skips image-only and short-context models', () => {
    const catalog = [
      model('image/maker:free', { architecture: { output_modalities: ['image'] } }),
      model('short/ctx:free', { context_length: 4096 }),
    ];
    expect(pickFreeModels(catalog)).toEqual([FREE_ROUTER]);
  });

  it('never lists the router twice', () => {
    expect(pickFreeModels([model(FREE_ROUTER)], [FREE_ROUTER])).toEqual([FREE_ROUTER]);
    expect(fallbackModels(['a:free', FREE_ROUTER])).toEqual(['a:free', FREE_ROUTER]);
  });
});

describe('model helpers', () => {
  it('reads the size from the name', () => {
    expect(sizeInBillions(model('meta-llama/llama-3.3-70b-instruct:free'))).toBe(70);
    expect(sizeInBillions(model('deepseek/deepseek-chat:free'))).toBeNull();
  });

  it('needs every price to be zero', () => {
    expect(isFree(model('a'))).toBe(true);
    expect(isFree(model('a', { pricing: { prompt: '0', completion: '0', request: '0.01' } }))).toBe(false);
    expect(isFree(model('a', { pricing: undefined }))).toBe(false);
  });
});
