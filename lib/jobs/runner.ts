// Shared wrapper for every job route: secret check, time limit (Deadline), job_runs log, JSON result.
import { NextRequest, NextResponse } from 'next/server';
import { rejectIfNotCron } from '@/lib/auth/cron';
import { getServiceClient } from '@/lib/db/server';
import { isWeekend, todaySLT } from '@/lib/dates';

export interface JobResult {
  processed: number;
  remaining?: number;
  llmCalls?: number;
  note?: string;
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
    const { data: run } = await db.from('job_runs').insert({ job: jobName, status: 'running' }).select('id').single();

    try {
      const result = await handler(request);
      await db
        .from('job_runs')
        .update({
          status: 'ok',
          finished_at: new Date().toISOString(),
          items_processed: result.processed,
          llm_calls: result.llmCalls ?? 0,
        })
        .eq('id', run?.id);
      return NextResponse.json({ job: jobName, remaining: 0, ...result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await db
        .from('job_runs')
        .update({ status: 'error', finished_at: new Date().toISOString(), error: message.slice(0, 1000) })
        .eq('id', run?.id);
      return NextResponse.json({ job: jobName, error: message }, { status: 500 });
    }
  };
}
