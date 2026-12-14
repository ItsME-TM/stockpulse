// Loads every scored signal and runs the old-vs-new rules check (Backtest page). Cached until new signals are saved.
import { unstable_cache } from 'next/cache';
import { getServiceClient } from '@/lib/db/server';
import { ANALYSIS_CACHE_SECONDS, ANALYSIS_TAG } from '@/lib/db/cache';
import { loadSamples } from './calibration-store';
import { compareRules, RuleComparison } from './validate';

export const loadRuleComparison = unstable_cache(
  async (): Promise<RuleComparison | null> => compareRules(await loadSamples(getServiceClient())),
  ['rule-comparison'],
  { revalidate: ANALYSIS_CACHE_SECONDS, tags: [ANALYSIS_TAG] },
);
