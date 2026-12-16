// How a finished job run is logged in job_runs. Pure, so it can be tested without a database.
export interface RunCounts {
  processed: number;
  remaining?: number;
}

// 'incomplete': the job finished cleanly but did nothing and still has work left (usually slow free AI models
// using up the time limit). It is not a crash, but it must not look like a normal 'ok' on the Admin page either.
export type FinishedStatus = 'ok' | 'incomplete';

export function finishedStatus(result: RunCounts): FinishedStatus {
  return result.processed === 0 && (result.remaining ?? 0) > 0 ? 'incomplete' : 'ok';
}

export const INCOMPLETE_NOTE = 'nothing done; the work is left for the next run';
