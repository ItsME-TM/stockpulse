// Tests: Gemini as a backup AI (lib/llm/gemini.ts) and the "a run failed" Telegram alert (lib/notify/run-alert.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/llm/budget', () => ({ consumeBudget: async () => true }));
vi.mock('@/lib/llm/saved-models', () => ({ loadSavedModels: async () => null }));

import {
  clearGeminiCache,
  configuredGeminiModels,
  loadGeminiModels,
  parseFlashName,
  pickGeminiModels,
  withGeminiBackup,
} from '@/lib/llm/gemini';
import { askJsonRace, chatTarget } from '@/lib/llm/openrouter';
import { FREE_ROUTER } from '@/lib/llm/models';
import { Deadline } from '@/lib/jobs/deadline';
import { readAlertSlot, readJobName, readRunId, runAlertText } from '@/lib/notify/run-alert';
import { z } from 'zod';

beforeEach(() => {
  clearGeminiCache();
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('picking Gemini models', () => {
  it('reads only stable text Flash and Flash-Lite names', () => {
    expect(parseFlashName('models/gemini-3.5-flash')).toEqual({ name: 'gemini-3.5-flash', version: 3.5, lite: false });
    expect(parseFlashName('gemini-3.1-flash-lite')).toEqual({ name: 'gemini-3.1-flash-lite', version: 3.1, lite: true });
    for (const skipped of ['gemini-3.8-flash-tts', 'gemini-3.5-flash-preview-11-2026', 'gemini-3-pro', 'gemini-3.5-flash-image', 'embedding-001']) {
      expect(parseFlashName(skipped)).toBeNull();
    }
  });

  it('takes the newest Flash first, then the newest Flash-Lite', () => {
    const ids = ['models/gemini-2.5-flash', 'models/gemini-3.5-flash', 'models/gemini-3.5-flash-tts', 'models/gemini-3.1-flash-lite', 'models/gemini-2.5-flash-lite'];
    expect(pickGeminiModels(ids)).toEqual(['gemini-3.5-flash', 'gemini-3.1-flash-lite']);
    expect(pickGeminiModels(['models/gemini-3-pro'])).toEqual([]);
  });

  it('uses GEMINI_MODELS when set, without the models/ or gemini: prefix', () => {
    vi.stubEnv('GEMINI_MODELS', ' models/gemini-a-flash , gemini:gemini-b-flash-lite,');
    expect(configuredGeminiModels()).toEqual(['gemini-a-flash', 'gemini-b-flash-lite']);
  });
});

describe('adding Gemini to the model list', () => {
  it('goes in just before openrouter/free', () => {
    expect(withGeminiBackup(['a:free', 'b:free', 'c:free', FREE_ROUTER], ['g-flash'], FREE_ROUTER)).toEqual([
      'a:free',
      'b:free',
      'c:free',
      'gemini:g-flash',
      FREE_ROUTER,
    ]);
  });

  it('joins the first race when fewer than three OpenRouter models work', () => {
    expect(withGeminiBackup(['a:free', FREE_ROUTER], ['g-flash', 'g-lite'], FREE_ROUTER).slice(0, 3)).toEqual(['a:free', 'gemini:g-flash', 'gemini:g-lite']);
  });

  it('changes nothing without Gemini models, and adds at the end without the router', () => {
    expect(withGeminiBackup(['a:free', FREE_ROUTER], [], FREE_ROUTER)).toEqual(['a:free', FREE_ROUTER]);
    expect(withGeminiBackup(['a:free'], ['g'], FREE_ROUTER)).toEqual(['a:free', 'gemini:g']);
  });
});

describe('loading Gemini models', () => {
  it('adds nothing and calls nothing without GEMINI_API_KEY', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('GEMINI_API_KEY', '');
    expect(await loadGeminiModels()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads Google's list once and keeps it", async () => {
    vi.stubEnv('GEMINI_API_KEY', 'key');
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'models/gemini-3.5-flash' }, { id: 'models/gemini-3.1-flash-lite' }] })));
    vi.stubGlobal('fetch', fetchSpy);
    expect(await loadGeminiModels()).toEqual(['gemini-3.5-flash', 'gemini-3.1-flash-lite']);
    expect(await loadGeminiModels()).toEqual(['gemini-3.5-flash', 'gemini-3.1-flash-lite']);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('gives no backup (and no error) when the list cannot be read', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'key');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 403 })));
    expect(await loadGeminiModels()).toEqual([]);
  });
});

describe('sending a call to the right service', () => {
  it('sends gemini: models to Google with the Gemini key and the plain model name', () => {
    vi.stubEnv('GEMINI_API_KEY', 'g-key');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-key');
    expect(chatTarget('gemini:gemini-3.5-flash')).toEqual({
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: 'g-key',
      model: 'gemini-3.5-flash',
    });
    expect(chatTarget('a/model:free')).toEqual({ url: 'https://openrouter.ai/api/v1/chat/completions', apiKey: 'or-key', model: 'a/model:free' });
  });

  it('answers with Gemini when every OpenRouter model is busy', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'g-key');
    vi.stubEnv('GEMINI_MODELS', 'gemini-3.5-flash');
    vi.stubEnv('OPENROUTER_MODELS', '');
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/models')) return new Response(JSON.stringify({ data: [] })); // OpenRouter's list: nothing free
        const body = JSON.parse(String(init?.body)) as { model: string };
        calls.push(`${new URL(url).host} ${body.model}`);
        if (url.includes('openrouter.ai')) return new Response('busy', { status: 429, headers: { 'retry-after': '0.001' } });
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }));
      }),
    );
    const result = await askJsonRace('system', 'user', z.object({ ok: z.boolean() }), new Deadline(60_000));
    expect(result).toEqual({ data: { ok: true }, model: 'gemini:gemini-3.5-flash' });
    expect(calls).toContain('generativelanguage.googleapis.com gemini-3.5-flash');
  });
});

describe('the "a run failed" alert', () => {
  it('accepts only known slots, numeric run ids and plain job names', () => {
    expect(readAlertSlot('morning')).toBe('morning');
    expect(readAlertSlot('hello')).toBeNull();
    expect(readAlertSlot(null)).toBeNull();
    expect(readRunId('51223772872')).toBe('51223772872');
    expect(readRunId('1; rm -rf')).toBeNull();
    expect(readJobName('market-brief')).toBe('market-brief');
    expect(readJobName('<b>hi</b>')).toBeNull();
  });

  it('says which run failed and links to it', () => {
    expect(runAlertText('morning', '123')).toBe(
      'StockPulse: the morning run failed. Some steps may not have finished. Details: https://github.com/ItsME-TM/stockpulse/actions/runs/123',
    );
    expect(runAlertText('manual', null, 'summarize')).toBe('StockPulse: the manual run (summarize) failed. Some steps may not have finished.');
  });
});
