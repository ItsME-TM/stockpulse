// Shared wrapper for every job route: secret check, time limit (Deadline), job_runs log, JSON result.
import { NextRequest, NextResponse } from 'next/server';
import { rejectIfNotCron } from '@/lib/auth/cron';
import { getServiceClient } from '@/lib/db/server';
import { isWeekend, todaySLT } from '@/lib/dates';
import { OutOfTimeError } from '@/lib/jobs/deadline';
import { finishedStatus, INCOMPLETE_NOTE } from '@/lib/jobs/status';

export interface JobResult {
  processed: number;
  remaining?: number;
  llmCalls?: number;
  note?: string;
  // Part of the job failed but the rest worked (a news feed or a world price could not be read). Saved in job_runs.error
  // on an 'ok' run, so the health check reports it instead of it hiding in the note.
  warning?: string;
}

interface JobOptions {
  // Skip on weekends and CSE holidays (jobs that only make sense on trading days).
  tradingDayOnly?: boolean;
}

async function isHoliday(dateString: string): Promise<boolean> {
  const db = getServiceClient();
  const { data } = await db.from('market_holidays').select('holiday_date').eq('holiday_date', dateString).maybeSingle();
  return Boolean(data);
}

// Vercel stops a function at its time limit (at most 300 s here) without running any of our code, so a run it
// stops stays 'running' in job_runs for good (scrape-news at 7:31 AM on 2026-12-17). Any run still 'running' after
// this long was stopped that way.
export const STOPPED_RUN_MINUTES = 10;
export const STOPPED_RUN_NOTE = "Stopped by the server's time limit before it finished, so no result was saved.";

// Marks runs that the time limit stopped as errors, so Admin shows them as failed instead of 'running'.
// Runs on every job start; a failure here never blocks the job itself.
async function closeStuckRuns(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - STOPPED_RUN_MINUTES * 60_000).toISOString();
    await getServiceClient()
      .from('job_runs')
      .update({ status: 'error', finished_at: new Date().toISOString(), error: STOPPED_RUN_NOTE })
      .eq('status', 'running')
      .lt('started_at', cutoff);
  } catch {
    // ignore: this is housekeeping
  }
}

// Wraps a job handler: checks the cron secret, logs to job_runs, returns { remaining } for chaining.
export function createJobRoute(jobName: string, handler: (request: NextRequest) => Promise<JobResult>, options: JobOptions = {}) {
  return async function handle(request: NextRequest): Promise<NextResponse> {
    const rejection = rejectIfNotCron(request);
    if (rejection) return rejection;

    const today = todaySLT();
    const force = request.nextUrl.searchParams.get('force') === '1';
    if (options.tradingDayOnly && !force && (isWeekend(today) || (await isHoliday(today)))) {
      return NextResponse.json({ job: jobName, skipped: 'non-trading day', remaining: 0 });
    }

    const db = getServiceClient();
    await closeStuckRuns();
    const { data: run } = await db.from('job_runs').insert({ job: jobName, status: 'running' }).select('id').single();

    try {
      const result = await handler(request);
      const status = finishedStatus(result);
      await db
        .from('job_runs')
        .update({
          status,
          finished_at: new Date().toISOString(),
          items_processed: result.processed,
          llm_calls: result.llmCalls ?? 0,
          error: status === 'incomplete' ? (result.note ?? INCOMPLETE_NOTE).slice(0, 1000) : (result.warning?.slice(0, 1000) ?? null),
        })
        .eq('id', run?.id);
      return NextResponse.json({ job: jobName, remaining: 0, ...result });
    } catch (error) {
      // Ran out of time before finishing (slow AI): not a failure. Report work left so the scheduler calls again.
      if (error instanceof OutOfTimeError) {
        await db
          .from('job_runs')
          .update({ status: 'incomplete', finished_at: new Date().toISOString(), items_processed: 0, error: error.message })
          .eq('id', run?.id);
        return NextResponse.json({ job: jobName, processed: 0, remaining: 1, note: error.message });
      }
      const message = error instanceof Error ? error.message : String(error);
      await db
        .from('job_runs')
        .update({ status: 'error', finished_at: new Date().toISOString(), error: message.slice(0, 1000) })
        .eq('id', run?.id);
      return NextResponse.json({ job: jobName, error: message }, { status: 500 });
    }
  };
}
