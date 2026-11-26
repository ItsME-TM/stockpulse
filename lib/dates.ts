// Date helpers in Sri Lanka time (UTC+5:30): today, weekends, days ago, add days, minutes into the day.
const SLT_OFFSET_MINUTES = 330; // UTC+5:30

// Returns YYYY-MM-DD for the current day in Sri Lanka time.
export function todaySLT(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + SLT_OFFSET_MINUTES * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function isWeekend(dateString: string): boolean {
  const day = new Date(dateString + 'T00:00:00Z').getUTCDay();
  return day === 0 || day === 6;
}

export function daysAgo(isoDate: string | Date, now: Date = new Date()): number {
  const time = typeof isoDate === 'string' ? new Date(isoDate).getTime() : isoDate.getTime();
  return (now.getTime() - time) / (24 * 60 * 60 * 1000);
}

export function addDays(dateString: string, days: number): string {
  const date = new Date(dateString + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Minutes since midnight in Sri Lanka time (e.g. 09:30 -> 570), for trading-hours checks.
export function minutesOfDaySLT(now: Date = new Date()): number {
  const shifted = new Date(now.getTime() + SLT_OFFSET_MINUTES * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}
