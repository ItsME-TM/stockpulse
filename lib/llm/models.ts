// Which free OpenRouter models to use. OpenRouter adds and removes free models all the time, so instead of a fixed
// list the app reads OpenRouter's live model list, keeps the models that are free right now and ranks them.
// OPENROUTER_MODELS is optional: models named there go first, but only while they are still free.

const MODELS_URL = 'https://openrouter.ai/api/v1/models';
const FETCH_TIMEOUT_MS = 8_000;
const CACHE_MS = 6 * 60 * 60 * 1000; // the list changes over days, not minutes
export const FREE_ROUTER = 'openrouter/free'; // OpenRouter picks any free model: always the last fallback
const MAX_PICKED = 3; // every failed try still counts against the free daily limit, so try only a few
const MIN_CONTEXT = 16_000; // report pages and news batches need room
const SMALL_MODEL_BILLIONS = 20; // "gemma-3-4b"-sized models give weak JSON; used only when nothing bigger is free

export interface CatalogModel {
  id: string;
  name?: string;
  created?: number;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string; request?: string };
  architecture?: { output_modalities?: string[] };
  supported_parameters?: string[];
}

function isZero(price: string | undefined): boolean {
  if (price === undefined) return true;
  return Number(price) === 0;
}

export function isFree(model: CatalogModel): boolean {
  const pricing = model.pricing;
  if (!pricing) return false;
  return isZero(pricing.prompt) && isZero(pricing.completion) && isZero(pricing.request);
}

function writesText(model: CatalogModel): boolean {
  const outputs = model.architecture?.output_modalities;
  if (!outputs) return true;
  return outputs.includes('text');
}

// "Llama 3.3 70B" -> 70; no size in the name -> null (usually a big hosted model).
export function sizeInBillions(model: CatalogModel): number | null {
  const text = `${model.id} ${model.name ?? ''}`;
  const match = text.match(/(\d+(?:\.\d+)?)\s?b\b/i);
  return match ? Number(match[1]) : null;
}

function supportsJson(model: CatalogModel): boolean {
  const parameters = model.supported_parameters ?? [];
  return parameters.includes('response_format') || parameters.includes('structured_outputs');
}

// Thinking models are slow and often hit the 40s call limit.
function isReasoningModel(model: CatalogModel): boolean {
  const parameters = model.supported_parameters ?? [];
  return parameters.includes('reasoning') || parameters.includes('include_reasoning');
}

// Lower is better: JSON support, then not small, then not a thinking model.
function groupOf(model: CatalogModel): number {
  const size = sizeInBillions(model);
  const isSmall = size !== null && size < SMALL_MODEL_BILLIONS;
  let group = 0;
  if (!supportsJson(model)) group += 4;
  if (isSmall) group += 2;
  if (isReasoningModel(model)) group += 1;
  return group;
}

export interface ModelChoice {
  prefer?: string[]; // learned from past results: tried after OPENROUTER_MODELS, before the ranked ones
  avoid?: string[]; // learned: left out of the ranked ones (still used if configured in OPENROUTER_MODELS)
}

// Pure: the models to try, in order. Preferred ones (still free) first, then the best-ranked free ones, then the router.
export function pickFreeModels(catalog: CatalogModel[], preferred: string[] = [], choice: ModelChoice = {}): string[] {
  const usable = catalog.filter(
    (model) => model.id !== FREE_ROUTER && isFree(model) && writesText(model) && (model.context_length ?? MIN_CONTEXT) >= MIN_CONTEXT,
  );
  const usableIds = new Set(usable.map((model) => model.id));

  const picked: string[] = [];
  for (const id of preferred) {
    if (usableIds.has(id) && !picked.includes(id)) picked.push(id);
  }
  for (const id of choice.prefer ?? []) {
    if (picked.length >= MAX_PICKED) break;
    if (usableIds.has(id) && !picked.includes(id)) picked.push(id);
  }
  const avoid = new Set(choice.avoid ?? []);

  const ranked = [...usable].sort((a, b) => {
    const groupDifference = groupOf(a) - groupOf(b);
    if (groupDifference !== 0) return groupDifference;
    return (b.created ?? 0) - (a.created ?? 0); // newer first
  });
  for (const model of ranked) {
    if (picked.length >= MAX_PICKED) break;
    if (!picked.includes(model.id) && !avoid.has(model.id)) picked.push(model.id);
  }

  picked.push(FREE_ROUTER);
  return picked;
}

export function preferredModels(): string[] {
  return (process.env.OPENROUTER_MODELS ?? '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
}

// Used when OpenRouter's list can't be read: whatever was configured, then the router.
export function fallbackModels(preferred: string[]): string[] {
  const models = preferred.filter((model) => model !== FREE_ROUTER);
  models.push(FREE_ROUTER);
  return models;
}

let cached: { catalog: CatalogModel[]; fetchedAt: number } | null = null;

async function fetchCatalog(): Promise<CatalogModel[]> {
  const response = await fetch(MODELS_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`model list -> ${response.status}`);
  const json = (await response.json()) as { data?: CatalogModel[] };
  return json.data ?? [];
}

// The models to try now. Reading the list is free (it is not a chat call); the list is cached for a few hours.
export async function loadModels(choice: ModelChoice = {}): Promise<string[]> {
  const preferred = preferredModels();
  if (cached && Date.now() - cached.fetchedAt < CACHE_MS) return pickFreeModels(cached.catalog, preferred, choice);
  try {
    const catalog = await fetchCatalog();
    cached = { catalog, fetchedAt: Date.now() };
    return pickFreeModels(catalog, preferred, choice);
  } catch {
    return fallbackModels(preferred); // not cached, so the next call tries the list again
  }
}
