// Job: tests OpenRouter's free models and saves the best three for the AI jobs that follow -> ai_models_daily.
import { createJobRoute } from '@/lib/jobs/runner';
import { Deadline } from '@/lib/jobs/deadline';
import { MAX_PICKED } from '@/lib/llm/models';
import { checkModels } from '@/lib/llm/model-check';
import { ModelTest, saveModels } from '@/lib/llm/saved-models';

export const maxDuration = 60;

function describe(test: ModelTest): string {
  return test.ok ? `${test.model} ok in ${Math.round(test.ms / 1000)}s` : `${test.model} failed: ${test.error}`;
}

// A problem here is a warning, never an error: the AI jobs still run, on the earlier picks or the ranked free list.
const handler = createJobRoute('pick-models', async () => {
  const { models, tests } = await checkModels(new Deadline());
  const note = `picked: ${models.join(', ') || 'none'} | ${tests.map(describe).join(' | ')}`;
  const result = { processed: models.length, llmCalls: tests.length, note };

  if (tests.length === 0) return { ...result, warning: "OpenRouter's model list could not be read, or has no free models" };
  if (models.length === 0) return { ...result, warning: 'No free AI model passed the test; the AI jobs use the earlier list' };
  try {
    await saveModels(models, tests);
  } catch (error) {
    return { ...result, processed: 0, warning: `${error instanceof Error ? error.message : 'Saving failed'} (has migration 0022 been run?)` };
  }
  if (models.length < MAX_PICKED) return { ...result, warning: `Only ${models.length} of ${tests.length} free AI models passed the test` };
  return result;
});

export { handler as GET, handler as POST };
