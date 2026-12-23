import { ZodType, ZodTypeDef } from 'zod';

// Output type T, any input type (schemas with .default() accept more than they return).
type JsonSchema<T> = ZodType<T, ZodTypeDef, unknown>;
import { consumeBudget } from './budget';
import { Deadline, OutOfTimeError } from '@/lib/jobs/deadline';
import { FREE_ROUTER, loadModels, ModelChoice } from './models';
import { GEMINI_CHAT_URL, geminiApiModel, isGeminiModel } from './gemini';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const MAX_BACKOFF_MS = 8000;
const LLM_CALL_TIMEOUT_MS = 40_000;
const MIN_USEFUL_CALL_MS = 10_000; // less time than this left: don't start a call (it would be cut off and still cost a request)
const WRITE_RESERVE_MS = 6_000; // time kept free after the call to save its results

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

// Models OpenRouter said are gone (404 / 410, e.g. "no longer free"): skipped for the rest of this run,
// so a long job doesn't spend a request on them again and again.
const goneModels = new Set<string>();
const GONE_STATUSES = [404, 410];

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

function callTimeoutMs(deadline?: Deadline, limitMs: number = LLM_CALL_TIMEOUT_MS): number {
  if (!deadline) return limitMs;
  return Math.min(limitMs, deadline.msLeft() - WRITE_RESERVE_MS);
}

// A timeout or network error says which model it was, so "all models failed" shows what to fix in OPENROUTER_MODELS.
export function fetchErrorMessage(model: string, error: unknown, timeoutMs: number): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return `${model} -> timed out after ${Math.round(timeoutMs / 1000)}s`;
  const message = error instanceof Error ? error.message : String(error);
  return `${model} -> ${message}`;
}

interface Reply {
  content: string;
  model: string; // the model that actually answered (openrouter/free picks one for us)
}

// One abort signal for a call: fires after `timeoutMs` or when `cancel` fires. A plain timer (cleared by the caller)
// rather than AbortSignal.timeout + AbortSignal.any, so the time limit covers reading the reply too and never
// depends on how the runtime keeps those signals alive.
export function callSignal(timeoutMs: number, cancel?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(Object.assign(new Error('timed out'), { name: 'TimeoutError' })), Math.max(0, timeoutMs));
  const onCancel = () => controller.abort(cancel?.reason);
  if (cancel?.aborted) onCancel();
  else cancel?.addEventListener('abort', onCancel, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      cancel?.removeEventListener('abort', onCancel);
    },
  };
}

async function callOnce(model: string, messages: ChatMessage[], deadline?: Deadline, limitMs?: number, cancel?: AbortSignal): Promise<Reply> {
  if (cancel?.aborted) throw new OutOfTimeError();
  if (callTimeoutMs(deadline, limitMs) < MIN_USEFUL_CALL_MS) throw new OutOfTimeError(); // checked before using the budget
  if (!(await consumeBudget())) throw new BudgetExhaustedError();
  // Measured again after the budget check (a database call), so a slow check can't push the call past the deadline.
  const timeoutMs = callTimeoutMs(deadline, limitMs);
  if (timeoutMs < MIN_USEFUL_CALL_MS) throw new OutOfTimeError();

  const call = callSignal(timeoutMs, cancel);
  try {
    return await sendAndRead(model, messages, call.signal, timeoutMs, deadline);
  } finally {
    call.done();
  }
}

async function sendAndRead(model: string, messages: ChatMessage[], signal: AbortSignal, timeoutMs: number, deadline?: Deadline): Promise<Reply> {
  let response: Response;
  try {
    const target = chatTarget(model);
    response = await fetch(target.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${target.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: target.model, messages, temperature: 0.2, response_format: { type: 'json_object' } }),
      signal,
    });
  } catch (error) {
    throw new Error(fetchErrorMessage(model, error, timeoutMs));
  }

  if (response.status === 429 || response.status >= 500) {
    const retryAfterSeconds = Number(response.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : 1500;
    const spareMs = deadline ? Math.max(0, deadline.msLeft() - MIN_USEFUL_CALL_MS) : MAX_BACKOFF_MS;
    await sleep(Math.min(waitMs, MAX_BACKOFF_MS, spareMs));
    throw new Error(`${model} -> ${response.status}`);
  }
  if (GONE_STATUSES.includes(response.status) && model !== FREE_ROUTER) goneModels.add(model);
  if (!response.ok) throw new Error(`${model} -> ${response.status} ${(await response.text()).slice(0, 200)}`);

  let json: { model?: string; choices?: { message?: { content?: string } }[] };
  try {
    json = (await response.json()) as typeof json;
  } catch (error) {
    throw new Error(fetchErrorMessage(model, error, timeoutMs)); // cut off while the reply was still arriving
  }
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${model} returned no content`);
  return { content, model: answeringModel(model, json.model) };
}

// Where a call goes: "gemini:..." models to Google's OpenAI-compatible endpoint (lib/llm/gemini.ts), the rest to OpenRouter.
export function chatTarget(model: string): { url: string; apiKey: string | undefined; model: string } {
  if (isGeminiModel(model)) return { url: GEMINI_CHAT_URL, apiKey: process.env.GEMINI_API_KEY, model: geminiApiModel(model) };
  return { url: OPENROUTER_URL, apiKey: process.env.OPENROUTER_API_KEY, model };
}

// The router names the model it picked in the reply; per-model accuracy needs that name, not "openrouter/free".
export function answeringModel(requested: string, reported: string | undefined): string {
  if (requested === FREE_ROUTER && reported && reported.trim()) return reported.trim();
  return requested;
}

// One question to one model, no retry and no fallback. Used to test models (lib/llm/model-check.ts).
export async function askModel<T>(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  schema: JsonSchema<T>,
  deadline: Deadline,
  limitMs: number,
): Promise<LlmResult<T>> {
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
  const reply = await callOnce(model, messages, deadline, limitMs);
  const parsed = parseWithSchema(reply.content, schema);
  if (!parsed.ok) throw new Error(`${model}: invalid JSON (${parsed.error})`);
  return { data: parsed.value, model: reply.model };
}

// Tries each model in order. For one model: one call, and if the JSON is invalid, ONE repair retry.
// With a deadline, calls are shortened to fit and OutOfTimeError is thrown instead of starting a call that can't finish.
// choice: models to try first or skip, learned from how their past answers turned out (stock analysis only).
export async function askJson<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: JsonSchema<T>,
  deadline?: Deadline,
  choice: ModelChoice = {},
): Promise<LlmResult<T>> {
  const errors: string[] = [];

  const models = (await loadModels(choice)).filter((model) => !goneModels.has(model));
  for (const model of models) {
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    try {
      const firstReply = await callOnce(model, messages, deadline);
      const firstTry = parseWithSchema(firstReply.content, schema);
      if (firstTry.ok) return { data: firstTry.value, model: firstReply.model };

      const repairMessages: ChatMessage[] = [
        ...messages,
        {
          role: 'user',
          content: `Your previous answer was invalid (${firstTry.error}). Reply again with ONLY valid JSON matching the requested format.`,
        },
      ];
      const secondReply = await callOnce(model, repairMessages, deadline);
      const secondTry = parseWithSchema(secondReply.content, schema);
      if (secondTry.ok) return { data: secondTry.value, model: secondReply.model };
      errors.push(`${model}: invalid JSON after repair`);
    } catch (error) {
      if (error instanceof BudgetExhaustedError || error instanceof OutOfTimeError) throw error;
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(`all models failed: ${errors.join(' | ')}`);
}

// For answers that must arrive (market brief, news summaries, stock analysis): asks the first few models AT THE SAME TIME and keeps the first valid
// answer, cancelling the others. One slow or stuck free model then can't use up the whole time limit, which is what
// made the brief fail on 2026-12-16. Costs up to `parallel` calls from the daily budget instead of one.
// If every model in the race fails, the remaining models are tried one by one while time is left.
export async function askJsonRace<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: JsonSchema<T>,
  deadline: Deadline,
  // signal: cancels every call of this race at once (e.g. the job's hard stop); the race then throws OutOfTimeError.
  options: { parallel?: number; callLimitMs?: number; choice?: ModelChoice; signal?: AbortSignal } = {},
): Promise<LlmResult<T>> {
  if (options.signal?.aborted) throw new OutOfTimeError();
  const parallel = options.parallel ?? 3;
  const callLimitMs = options.callLimitMs ?? LLM_CALL_TIMEOUT_MS;
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
  const models = (await loadModels(options.choice ?? {})).filter((model) => !goneModels.has(model));
  const racers = models.slice(0, parallel);
  const errors: string[] = [];
  const cancel = new AbortController();
  const stopRace = () => cancel.abort();
  options.signal?.addEventListener('abort', stopRace, { once: true });

  let budgetHit = false;
  const attempt = async (model: string): Promise<LlmResult<T>> => {
    let reply: Reply;
    try {
      reply = await callOnce(model, messages, deadline, callLimitMs, cancel.signal);
    } catch (error) {
      if (error instanceof BudgetExhaustedError) budgetHit = true;
      throw error;
    }
    const parsed = parseWithSchema(reply.content, schema);
    if (!parsed.ok) throw new Error(`${model}: invalid JSON (${parsed.error})`);
    return { data: parsed.value, model: reply.model };
  };

  try {
    const winner = await firstSuccess(racers.map((model) => attempt(model)), errors);
    if (winner) {
      cancel.abort(); // the other models' answers are no longer needed
      return winner;
    }
    if (budgetHit) throw new BudgetExhaustedError();
    if (options.signal?.aborted) throw new OutOfTimeError();

    for (const model of models.slice(parallel)) {
      try {
        return await attempt(model);
      } catch (error) {
        if (error instanceof BudgetExhaustedError || error instanceof OutOfTimeError) throw error;
        if (options.signal?.aborted) throw new OutOfTimeError();
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    if (!deadline.hasTimeFor(MIN_USEFUL_CALL_MS + WRITE_RESERVE_MS)) throw new OutOfTimeError();
    throw new Error(`all models failed: ${errors.join(' | ')}`);
  } finally {
    options.signal?.removeEventListener('abort', stopRace);
  }
}

// Resolves with the first promise that succeeds, or null when all fail (their messages go into `errors`).
export async function firstSuccess<T>(attempts: Promise<T>[], errors: string[]): Promise<T | null> {
  if (attempts.length === 0) return null;
  return new Promise((resolve) => {
    let pending = attempts.length;
    let done = false;
    for (const attempt of attempts) {
      attempt.then(
        (value) => {
          if (!done) {
            done = true;
            resolve(value);
          }
        },
        (error: unknown) => {
          errors.push(error instanceof Error ? error.message : String(error));
          pending -= 1;
          if (pending === 0 && !done) resolve(null);
        },
      );
    }
  });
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
