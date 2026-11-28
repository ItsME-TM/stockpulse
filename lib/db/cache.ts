// Shared, short-lived caches for whole-market data that is the same for every user (prices, ratios, stats, sectors).
// Most pages and bot commands need it; without a cache each visit re-reads ~300 stocks from five tables.
// The jobs that change the data clear the cache right away (revalidateTag), so nothing waits for the timer after a job.
import { revalidateTag } from 'next/cache';

export const MARKET_DATA_TAG = 'market-data'; // prices, CSE stats, TradingView ratios, report fundamentals
export const ANALYSIS_TAG = 'analysis'; // AI signals (the "did following the AI pay?" replay)
export const HOLDERS_TAG = 'holders'; // top-20 shareholder lists (business groups)

export const MARKET_CACHE_SECONDS = 600;
export const ANALYSIS_CACHE_SECONDS = 3600;
export const HOLDERS_CACHE_SECONDS = 6 * 3600; // the lists change only when the shareholders job reads a new report

// Called at the end of a job. Never fails the job: outside a request (tests, scripts) there is no cache to clear.
export function clearCache(tag: string): void {
  try {
    revalidateTag(tag);
  } catch {
    // nothing cached here
  }
}
