// How much do past signals really prove? (pure)
// A stock gets a signal every day, but each is graded over the next 5 days, so Monday's and Tuesday's results are
// almost the same event. Counting them as separate cases makes the learning far too sure of itself.

export const RESULT_DAYS = 5; // trading days a signal needs before its result is known

export interface DatedSample {
  stockId?: number | null;
  date?: string | null;
}

function dayNumbers(samples: DatedSample[]): Map<string, number> {
  const dates = Array.from(new Set(samples.map((sample) => sample.date).filter((date): date is string => Boolean(date)))).sort();
  return new Map(dates.map((date, index) => [date, index]));
}

// The number of separate cases: per stock, signals at least 5 trading days apart, so their results do not overlap.
// Samples without a stock or date can't be placed and count one each.
export function independentCases(samples: DatedSample[]): number {
  const dayOf = dayNumbers(samples);
  const daysByStock = new Map<number, number[]>();
  let count = 0;
  for (const sample of samples) {
    if (sample.stockId == null || !sample.date) {
      count += 1;
      continue;
    }
    const days = daysByStock.get(sample.stockId) ?? [];
    days.push(dayOf.get(sample.date) as number);
    daysByStock.set(sample.stockId, days);
  }
  for (const days of daysByStock.values()) {
    let last = -Infinity;
    for (const day of days.sort((a, b) => a - b)) {
      if (day - last < RESULT_DAYS) continue;
      count += 1;
      last = day;
    }
  }
  return count;
}

// Older signals to learn from, newest ones to test on. Split between days (never inside one), and with a gap: signals
// whose 5-day result was not known yet when the test starts are left out, or the learning would peek into the test.
export function splitByDate<T extends DatedSample>(samples: T[], trainShare: number): { train: T[]; test: T[] } {
  const rows = samples.filter((sample) => Boolean(sample.date)).sort((a, b) => (a.date as string).localeCompare(b.date as string));
  if (rows.length === 0) return { train: [], test: [] };
  const dayOf = dayNumbers(rows);
  const day = (row: T) => dayOf.get(row.date as string) as number;
  const testStart = day(rows[Math.min(rows.length - 1, Math.floor(rows.length * trainShare))]);
  return { train: rows.filter((row) => day(row) + RESULT_DAYS <= testStart), test: rows.filter((row) => day(row) >= testStart) };
}
