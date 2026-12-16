// Shared limits for the batch jobs that wait on free AI models (news summaries, stock analysis).
// Each answer is asked of 3 free models at once (askJsonRace), so one slow or stuck model can't stall the job,
// and the job gets Vercel's full 300 s (the free plan's most) instead of 60 s.
import { Deadline } from './deadline';

export const AI_JOB_TIME_MS = 285_000; // of the route's 300 s maxDuration; ~15 s kept for startup and saving
export const RACE_MODELS = 3; // models asked at once per answer; the first valid answer wins
export const RACE_CALL_LIMIT_MS = 120_000; // a model gets up to 2 minutes, leaving time for a backup model
// OpenRouter's free models allow about 20 requests a minute. A race sends 3, so races start at least 9 s apart.
export const MIN_RACE_GAP_MS = 9_000;

// How long to wait before starting the next race so requests stay under the per-minute limit.
// Never waits past the point where the deadline couldn't fit another useful race.
export function msToWaitBeforeRace(lastRaceStartedAt: number | null, now: number, msLeft: number, minUsefulMs: number): number {
  if (lastRaceStartedAt === null) return 0;
  const wait = Math.max(0, lastRaceStartedAt + MIN_RACE_GAP_MS - now);
  return Math.min(wait, Math.max(0, msLeft - minUsefulMs));
}

export async function paceRace(lastRaceStartedAt: number | null, deadline: Deadline, minUsefulMs: number): Promise<number> {
  const wait = msToWaitBeforeRace(lastRaceStartedAt, Date.now(), deadline.msLeft(), minUsefulMs);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  return Date.now();
}
