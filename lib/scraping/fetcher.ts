// Polite web fetcher: browser-like user agent, about 1 request per second per site, retries.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 StockPulseLK/0.1 (personal research)';
const MIN_DELAY_MS = 1000; // about 1 request per second per domain
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 15000;

const lastRequestByDomain = new Map<string, number>();

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForDomain(hostname: string): Promise<void> {
  const last = lastRequestByDomain.get(hostname) ?? 0;
  const wait = last + MIN_DELAY_MS - Date.now();
  lastRequestByDomain.set(hostname, Math.max(Date.now(), last + MIN_DELAY_MS));
  if (wait > 0) await sleep(wait);
}

export interface FetchOptions extends RequestInit {
  retries?: number;
}

// Polite fetch: per-domain rate limit, browser-like User-Agent, timeout, retry on 429/5xx.
export async function politeFetch(url: string, options: FetchOptions = {}): Promise<Response> {
  const hostname = new URL(url).hostname;
  const retries = options.retries ?? MAX_RETRIES;
  const { retries: _ignored, ...requestInit } = options;

  for (let attempt = 0; attempt <= retries; attempt++) {
    await waitForDomain(hostname);
    try {
      const response = await fetch(url, {
        ...requestInit,
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...(requestInit.headers ?? {}) },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === retries) return response;
    } catch (error) {
      if (attempt === retries) throw error;
    }
    await sleep(1000 * 2 ** attempt);
  }
  throw new Error(`fetch failed: ${url}`);
}

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  const response = await politeFetch(url, options);
  if (!response.ok) throw new Error(`GET ${url} -> ${response.status}`);
  return response.text();
}
