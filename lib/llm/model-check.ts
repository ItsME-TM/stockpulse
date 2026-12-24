// Tests free models with a small real task (summarise two news items) and keeps the best three.
// Being on OpenRouter's free list says nothing about whether a model answers: on 2026-12-21 one listed model refused
// every call (429) and another never answered within 2 minutes.
import { Deadline } from '@/lib/jobs/deadline';
import { isSmallModel, loadCandidates, MAX_PICKED } from './models';
import { askModel } from './openrouter';
import { SUMMARIZER_SYSTEM } from './prompts/prompts';
import { ModelTest } from './saved-models';
import { articleSummaryBatchSchema } from './schemas';

export const MAX_CANDIDATES = 16;
export const TEST_WAVE = 8; // tested at once; leaves room under the free limit of about 20 requests a minute
const WAVE_GAP_MS = 45_000; // so two waves never add up to more than 16 requests in a minute with the next job's first calls
const TEST_LIMIT_MS = 40_000;

const TEST_ARTICLES = [
  {
    article_id: 'test-1',
    title: 'Central Bank cuts policy rate by 25 basis points',
    source: 'Test',
    text: 'The Central Bank of Sri Lanka reduced its overnight policy rate by 25 basis points on Tuesday, citing low inflation. Analysts expect bank lending rates to ease over the coming months, which would support construction and consumer companies.',
  },
  {
    article_id: 'test-2',
    title: 'Tea exports fall 8% as weather hits output',
    source: 'Test',
    text: 'Sri Lanka tea export earnings fell 8 percent in the last quarter after heavy rain reduced harvests in the central highlands. Plantation companies warned that profits would be lower, although auction prices rose slightly in the final month.',
  },
];
const TEST_PROMPT = `Tracked stocks: none\n\nArticles:\n${JSON.stringify(TEST_ARTICLES)}`;

export async function testModel(model: string, deadline: Deadline): Promise<ModelTest> {
  const startedAt = Date.now();
  try {
    const { data } = await askModel(model, SUMMARIZER_SYSTEM, TEST_PROMPT, articleSummaryBatchSchema, deadline, TEST_LIMIT_MS);
    const answered = new Set(data.results.map((result) => result.article_id));
    const missing = TEST_ARTICLES.filter((article) => !answered.has(article.article_id)).length;
    return { model, ok: missing === 0, ms: Date.now() - startedAt, error: missing === 0 ? null : `left out ${missing} of ${TEST_ARTICLES.length} articles` };
  } catch (error) {
    return { model, ok: false, ms: Date.now() - startedAt, error: (error instanceof Error ? error.message : String(error)).slice(0, 200) };
  }
}

// Pure: the models that passed, full-size ones before small ones (small ones are quick but write weaker answers), then the fastest.
export function chooseModels(tests: ModelTest[]): string[] {
  return tests
    .filter((test) => test.ok)
    .sort((a, b) => Number(isSmallModel(a.model)) - Number(isSmallModel(b.model)) || a.ms - b.ms)
    .slice(0, MAX_PICKED)
    .map((test) => test.model);
}

// Tests the best-ranked free models first, and the next ones only when fewer than three passed.
// lastOk: when each model last passed, from the earlier checks. It is kept for models that fail now (often just busy).
export async function checkModels(
  deadline: Deadline,
  lastOk: Map<string, string> = new Map(),
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<{ models: string[]; tests: ModelTest[] }> {
  const candidates = await loadCandidates(MAX_CANDIDATES);
  const tests: ModelTest[] = [];
  for (let start = 0; start < candidates.length; start += TEST_WAVE) {
    const waveStartedAt = Date.now();
    tests.push(...(await Promise.all(candidates.slice(start, start + TEST_WAVE).map((model) => testModel(model, deadline)))));
    const moreToTest = start + TEST_WAVE < candidates.length;
    if (!moreToTest || chooseModels(tests).length >= MAX_PICKED) break;
    await sleep(Math.max(0, WAVE_GAP_MS - (Date.now() - waveStartedAt)));
  }
  const now = new Date().toISOString();
  return { models: chooseModels(tests), tests: tests.map((test) => ({ ...test, last_ok: test.ok ? now : (lastOk.get(test.model) ?? null) })) };
}
