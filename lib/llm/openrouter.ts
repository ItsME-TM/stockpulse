import { ZodType, ZodTypeDef } from 'zod';

// Output type T, any input type (schemas with .default() accept more than they return).
type JsonSchema<T> = ZodType<T, ZodTypeDef, unknown>;
import { consumeBudget } from './budget';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const MAX_BACKOFF_MS = 8000;

export class BudgetExhaustedError extends Error {
  constructor() {
    super('LLM daily budget exhausted');
  }
}

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export interface LlmResult<T> {
  data: T;
  model: string;
}

function modelList(): string[] {
  const models = (process.env.OPENROUTER_MODELS ?? '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
  if (models.length === 0) throw new Error('OPENROUTER_MODELS is empty');
  return models;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// Models sometimes wrap JSON in ```json fences or add a sentence around it.
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.search(/[[{]/);
    const end = Math.max(candidate.lastIndexOf(']'), candidate.lastIndexOf('}'));
    if (start === -1 || end <= start) throw new Error('no JSON found in model output');
    return JSON.parse(candidate.slice(start, end + 1));
  }
}

async function callOnce(model: string, messages: ChatMessage[]): Promise<string> {
  if (!(await consumeBudget())) throw new BudgetExhaustedError();

  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, messages, temperature: 0.2, response_format: { type: 'json_object' } }),
    signal: AbortSignal.timeout(60000),
  });

  if (response.status === 429 || response.status >= 500) {
    const retryAfterSeconds = Number(response.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : 1500;
    await sleep(Math.min(waitMs, MAX_BACKOFF_MS));
    throw new Error(`${model} -> ${response.status}`);
  }
  if (!response.ok) throw new Error(`${model} -> ${response.status} ${(await response.text()).slice(0, 200)}`);

  const json = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${model} returned no content`);
  return content;
}

// Tries each model in order. For one model: one call, and if the JSON is invalid, ONE repair retry.
export async function askJson<T>(systemPrompt: string, userPrompt: string, schema: JsonSchema<T>): Promise<LlmResult<T>> {
  const errors: string[] = [];

  for (const model of modelList()) {
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    try {
      const firstReply = await callOnce(model, messages);
      const firstTry = parseWithSchema(firstReply, schema);
      if (firstTry.ok) return { data: firstTry.value, model };

      const repairMessages: ChatMessage[] = [
        ...messages,
        {
          role: 'user',
          content: `Your previous answer was invalid (${firstTry.error}). Reply again with ONLY valid JSON matching the requested format.`,
        },
      ];
      const secondReply = await callOnce(model, repairMessages);
      const secondTry = parseWithSchema(secondReply, schema);
      if (secondTry.ok) return { data: secondTry.value, model };
      errors.push(`${model}: invalid JSON after repair`);
    } catch (error) {
      if (error instanceof BudgetExhaustedError) throw error;
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(`all models failed: ${errors.join(' | ')}`);
}

function parseWithSchema<T>(text: string, schema: JsonSchema<T>): { ok: true; value: T } | { ok: false; error: string } {
  try {
    const parsed = schema.safeParse(extractJson(text));
    if (parsed.success) return { ok: true, value: parsed.data };
    return { ok: false, error: parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'parse error' };
  }
}
