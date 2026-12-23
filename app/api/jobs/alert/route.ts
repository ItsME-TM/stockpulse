// Job: sends "a scheduled run failed" to Telegram. Called by the GitHub workflow's failure step with the cron secret.
// ?slot=morning|intraday|evening|saturday|manual  &run=<GitHub run id>  &job=<manual job name>
import { NextRequest, NextResponse } from 'next/server';
import { rejectIfNotCron } from '@/lib/auth/cron';
import { sendTelegram, telegramConfigured } from '@/lib/notify/telegram';
import { readAlertSlot, readJobName, readRunId, runAlertText } from '@/lib/notify/run-alert';

export const maxDuration = 30;

async function handler(request: NextRequest): Promise<NextResponse> {
  const rejection = rejectIfNotCron(request);
  if (rejection) return rejection;

  const params = request.nextUrl.searchParams;
  const slot = readAlertSlot(params.get('slot'));
  if (!slot) return NextResponse.json({ error: 'unknown slot' }, { status: 400 });
  if (!telegramConfigured()) return NextResponse.json({ error: 'Telegram is not set up in the app' }, { status: 500 });

  try {
    await sendTelegram(runAlertText(slot, readRunId(params.get('run')), readJobName(params.get('job'))));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Telegram failed' }, { status: 502 });
  }
  return NextResponse.json({ job: 'alert', processed: 1, remaining: 0 });
}

export { handler as GET, handler as POST };
