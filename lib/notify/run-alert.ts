// The "a scheduled run failed" message. The GitHub workflow calls /api/jobs/alert when a run fails, so the alert uses
// the bot token and chat id the app already has (no extra GitHub secrets needed). Only fixed words go out: the slot
// name must be a known one and the run id must be a number, so nobody holding the cron secret can send other text.

export const ALERT_SLOTS = ['morning', 'intraday', 'evening', 'saturday', 'manual'] as const;
export type AlertSlot = (typeof ALERT_SLOTS)[number];

const REPO_ACTIONS_URL = 'https://github.com/ItsME-TM/stockpulse/actions/runs';
const SLOT_LABEL: Record<AlertSlot, string> = {
  morning: 'morning run',
  intraday: 'live price check',
  evening: 'evening run',
  saturday: 'Saturday run',
  manual: 'manual run',
};

export function readAlertSlot(value: string | null): AlertSlot | null {
  return ALERT_SLOTS.find((slot) => slot === value) ?? null;
}

export function readRunId(value: string | null): string | null {
  return value && /^\d{1,20}$/.test(value) ? value : null;
}

// "StockPulse: the morning run failed. Some steps may not have finished. Details: <link>"
export function runAlertText(slot: AlertSlot, runId: string | null, job: string | null = null): string {
  const what = slot === 'manual' && job ? `the manual run (${job})` : `the ${SLOT_LABEL[slot]}`;
  const details = runId ? ` Details: ${REPO_ACTIONS_URL}/${runId}` : '';
  return `StockPulse: ${what} failed. Some steps may not have finished.${details}`;
}

// The manual-run job name, only when it is a plain job name like "market-brief".
export function readJobName(value: string | null): string | null {
  return value && /^[a-z][a-z-]{1,30}$/.test(value) ? value : null;
}
