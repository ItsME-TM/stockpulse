// Google Gemini as a backup to the free OpenRouter models. On 2026-12-21 every free OpenRouter model was busy (429) or
// never answered, so the morning brief failed. Gemini's free tier is a separate service with its own limits, so it
// can still answer when OpenRouter can't.
// Optional: works only when GEMINI_API_KEY is set (a free key from Google AI Studio). GEMINI_MODELS (comma-separated,
// e.g. "gemini-x-flash,gemini-x-flash-lite") picks the models; without it the app reads Google's model list and uses
// the newest stable Flash and Flash-Lite.
// Gemini models are named "gemini:<model>" inside the app, so the call goes to Google and not to OpenRouter.
// Gemini calls count toward the same daily AI budget as OpenRouter calls (lib/llm/budget.ts).

export const GEMINI_PREFIX = 'gemini:';
export const GEMINI_CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/models';
const FETCH_TIMEOUT_MS = 8_000;
const CACHE_MS = 6 * 60 * 60 * 1000;
export const MAX_GEMINI_MODELS = 2; // a backup: one good model and one with more free requests a day

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function isGeminiModel(model: string): boolean {
  return model.startsWith(GEMINI_PREFIX);
}

// "gemini:gemini-x-flash" -> "gemini-x-flash" (the name Google expects).
export function geminiApiModel(model: string): string {
  return model.slice(GEMINI_PREFIX.length);
}

// "models/gemini-3.5-flash" -> { version: 3.5, lite: false }; null for anything that isn't a stable text Flash model
// (previews, experiments, image, audio, live and speech models change or vanish without notice).
export function parseFlashName(id: string): { name: string; version: number; lite: boolean } | null {
  const name = id.replace(/^models\//, '');
  const match = name.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?$/);
  if (!match) return null;
  return { name, version: Number(match[1]), lite: Boolean(match[2]) };
}

// Pure: from Google's model list, the newest stable Flash first (better answers), then the newest Flash-Lite (more free requests).
export function pickGeminiModels(ids: string[]): string[] {
  const parsed = ids.map(parseFlashName).filter((model): model is NonNullable<typeof model> => model !== null);
  const newest = (lite: boolean) =>
    parsed.filter((model) => model.lite === lite).sort((a, b) => b.version - a.version)[0]?.name;
  return [newest(false), newest(true)].filter((name): name is string => Boolean(name)).slice(0, MAX_GEMINI_MODELS);
}

export function configuredGeminiModels(): string[] {
  return (process.env.GEMINI_MODELS ?? '')
    .split(',')
    .map((model) => model.trim().replace(/^models\//, '').replace(new RegExp(`^${GEMINI_PREFIX}`), ''))
    .filter(Boolean);
}

// Pure: puts the Gemini models in just before openrouter/free (the slowest last resort), or at the end without it.
// With three working OpenRouter models Gemini is then the next try after them; with fewer it joins the first race.
export function withGeminiBackup(models: string[], gemini: string[], lastResort: string): string[] {
  const backup = gemini.map((model) => `${GEMINI_PREFIX}${model}`).filter((model) => !models.includes(model));
  if (backup.length === 0) return models;
  const at = models.indexOf(lastResort);
  if (at === -1) return [...models, ...backup];
  return [...models.slice(0, at), ...backup, ...models.slice(at)];
}

let cached: { models: string[]; fetchedAt: number } | null = null;

async function fetchGeminiModelIds(): Promise<string[]> {
  const response = await fetch(GEMINI_MODELS_URL, {
    headers: { Authorization: `Bearer ${process.env.GEMINI_API_KEY}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Gemini model list -> ${response.status}`);
  const json = (await response.json()) as { data?: { id?: string }[] };
  return (json.data ?? []).map((model) => model.id ?? '').filter(Boolean);
}

// The Gemini models to add as backup ([] when no key is set). Never throws: a failed list read just means no backup this time.
export async function loadGeminiModels(): Promise<string[]> {
  if (!geminiConfigured()) return [];
  const configured = configuredGeminiModels();
  if (configured.length > 0) return configured.slice(0, MAX_GEMINI_MODELS);
  if (cached && Date.now() - cached.fetchedAt < CACHE_MS) return cached.models;
  try {
    const models = pickGeminiModels(await fetchGeminiModelIds());
    cached = { models, fetchedAt: Date.now() };
    return models;
  } catch {
    return []; // not cached, so the next call tries again
  }
}

// For tests.
export function clearGeminiCache(): void {
  cached = null;
}
