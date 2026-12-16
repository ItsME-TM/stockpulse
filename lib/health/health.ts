// App health: is the data the app runs on still arriving? Pure.
// Everything depends on the scheduled jobs, so a job that keeps failing, or prices that stop updating, should reach
// you on Telegram instead of waiting for you to open the Admin page.
import { addDays, isWeekend } from '@/lib/dates';
import { blocks, bullet, section, title } from '@/lib/telegram/layout';

export const PRICES_READY_MINUTES = 16 * 60 + 30; // 16:30 SLT: the 15:15 end-of-day job (and its 15:30 backup) are done
export const STUCK_RUN_MINUTES = 15; // a run still "running" after this was cut off (Vercel stops functions at 60 s)
export const NEWS_STALE_HOURS = 36;
const ERROR_TEXT_CHARS = 120;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MAX_DAYS_BACK = 14;
const SLT_OFFSET_MS = 330 * MS_PER_MINUTE; // UTC+5:30

export interface JobRunRow {
  job: string;
  status: string; // 'running' | 'ok' | 'incomplete' | 'error'
  startedAt: string; // ISO timestamp
  error: string | null;
}

export interface HealthInput {
  today: string; // YYYY-MM-DD in Sri Lanka time
  minutesOfDay: number; // Sri Lanka time
  nowMs: number;
  holidays: Set<string>; // CSE holidays around today
  latestPriceDate: string | null;
  runs: JobRunRow[]; // today's runs, any order
  llmUsed: number;
  llmBudget: number;
  newestNewsAt: string | null; // ISO timestamp of the newest article fetched
}

export interface HealthReport {
  problems: string[];
  fine: string[];
}

export function isTradingDay(date: string, holidays: Set<string>): boolean {
  return !isWeekend(date) && !holidays.has(date);
}

// The newest trading day whose closing prices should be loaded by now.
export function expectedPriceDate(today: string, minutesOfDay: number, holidays: Set<string>): string {
  if (isTradingDay(today, holidays) && minutesOfDay >= PRICES_READY_MINUTES) return today;
  let day = addDays(today, -1);
  for (let step = 0; step < MAX_DAYS_BACK && !isTradingDay(day, holidays); step++) day = addDays(day, -1);
  return day;
}

// HH:MM in Sri Lanka time.
function timeOf(iso: string): string {
  const shifted = new Date(Date.parse(iso) + SLT_OFFSET_MS);
  return shifted.toISOString().slice(11, 16);
}

// The newest run of each job, and whether it failed or was cut off.
function jobProblems(runs: JobRunRow[], nowMs: number): string[] {
  const newest = new Map<string, JobRunRow>();
  for (const run of runs) {
    const seen = newest.get(run.job);
    if (!seen || run.startedAt > seen.startedAt) newest.set(run.job, run);
  }
  const problems: string[] = [];
  for (const run of newest.values()) {
    if (run.status === 'error') {
      const reason = (run.error ?? 'no message').slice(0, ERROR_TEXT_CHARS);
      problems.push(`The ${run.job} job failed at ${timeOf(run.startedAt)}: ${reason}`);
      continue;
    }
    if (run.status === 'incomplete') {
      problems.push(`The ${run.job} job ran out of time at ${timeOf(run.startedAt)} with nothing done (usually slow free AI); its work waits for the next run.`);
      continue;
    }
    if (run.status === 'ok' && run.error) {
      // Finished, but part of it failed (a news feed or a world price): see JobResult.warning.
      problems.push(`The ${run.job} job at ${timeOf(run.startedAt)} worked, but part of it failed: ${run.error.slice(0, ERROR_TEXT_CHARS)}`);
      continue;
    }
    const minutesRunning = (nowMs - Date.parse(run.startedAt)) / MS_PER_MINUTE;
    if (run.status === 'running' && minutesRunning > STUCK_RUN_MINUTES) {
      problems.push(`The ${run.job} job started at ${timeOf(run.startedAt)} and never finished (probably cut off at the 60-second limit).`);
    }
  }
  return problems.sort();
}

export function checkHealth(input: HealthInput): HealthReport {
  const problems: string[] = [];
  const fine: string[] = [];

  const expected = expectedPriceDate(input.today, input.minutesOfDay, input.holidays);
  if (input.latestPriceDate === null) {
    problems.push('No closing prices on file yet: run Admin → Market data.');
  } else if (input.latestPriceDate < expected) {
    problems.push(`Closing prices stop at ${input.latestPriceDate}, but ${expected} should be in by now. Check the market-data job (Admin → Market data).`);
  } else {
    fine.push(`Closing prices up to date (${input.latestPriceDate}).`);
  }

  const failed = jobProblems(input.runs, input.nowMs);
  if (failed.length > 0) problems.push(...failed);
  else fine.push(`No failed jobs today (${input.runs.length} runs).`);

  if (input.llmUsed >= input.llmBudget) {
    problems.push(`The AI's daily allowance (${input.llmBudget} calls) is used up: summaries and signals wait until tomorrow.`);
  } else {
    fine.push(`AI calls today: ${input.llmUsed} of ${input.llmBudget}.`);
  }

  if (input.newestNewsAt === null) {
    problems.push('No news articles on file yet: run Admin → Scrape news.');
  } else {
    const hours = (input.nowMs - Date.parse(input.newestNewsAt)) / MS_PER_HOUR;
    if (hours > NEWS_STALE_HOURS) problems.push(`No new news for ${Math.round(hours)} hours: check the scrape-news job.`);
    else fine.push('News is arriving.');
  }

  return { problems, fine };
}

export function formatHealth(report: HealthReport): string {
  if (report.problems.length === 0) return blocks(title('✅', 'App health: all good'), report.fine.map(bullet).join('\n'));
  return blocks(
    title('⚠️', 'App health: needs a look'),
    [section('Problems'), ...report.problems.map(bullet)].join('\n'),
    report.fine.length > 0 ? [section('Fine'), ...report.fine.map(bullet)].join('\n') : null,
  );
}
