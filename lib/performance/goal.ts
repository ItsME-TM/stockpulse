// Wealth goal planner: where steady monthly saving gets you at different yearly returns. Pure.
// Monthly compounding; returns are before tax and inflation.

const MONTHS_PER_YEAR = 12;
const MAX_MONTHS = 50 * MONTHS_PER_YEAR;
const MIN_DAYS_FOR_REAL_RETURN = 90; // a few weeks of returns, turned into a yearly figure, would mislead

function monthlyRate(yearlyPct: number): number {
  return Math.pow(1 + yearlyPct / 100, 1 / MONTHS_PER_YEAR) - 1;
}

export function projectValue(startRs: number, monthlyRs: number, yearlyPct: number, months: number): number {
  const rate = monthlyRate(yearlyPct);
  if (rate === 0) return startRs + monthlyRs * months;
  const growth = Math.pow(1 + rate, months);
  return startRs * growth + (monthlyRs * (growth - 1)) / rate;
}

// Months until the goal is reached; null if not within 50 years.
export function monthsToGoal(startRs: number, monthlyRs: number, yearlyPct: number, goalRs: number): number | null {
  if (startRs >= goalRs) return 0;
  const rate = monthlyRate(yearlyPct);
  let value = startRs;
  for (let month = 1; month <= MAX_MONTHS; month += 1) {
    value = value * (1 + rate) + monthlyRs;
    if (value >= goalRs) return month;
  }
  return null;
}

// Monthly saving needed to reach the goal in the given months.
export function requiredMonthly(startRs: number, yearlyPct: number, goalRs: number, months: number): number {
  if (months <= 0) return 0;
  const rate = monthlyRate(yearlyPct);
  if (rate === 0) return Math.max(0, (goalRs - startRs) / months);
  const growth = Math.pow(1 + rate, months);
  return Math.max(0, ((goalRs - startRs * growth) * rate) / (growth - 1));
}

// A return over some days, as a yearly rate. Null when the period is too short to mean anything.
export function annualisedPct(totalPct: number | null, days: number): number | null {
  if (totalPct === null || days < MIN_DAYS_FOR_REAL_RETURN) return null;
  return (Math.pow(1 + totalPct / 100, 365 / days) - 1) * 100;
}

export interface GoalRate {
  label: string;
  yearlyPct: number;
}

export interface GoalRow extends GoalRate {
  valueAtEnd: number;
  monthsToGoal: number | null;
  monthlyNeeded: number;
}

export interface GoalInput {
  startRs: number;
  monthlyRs: number;
  goalRs: number;
  years: number;
  rates: GoalRate[];
}

export function goalPlan(input: GoalInput): GoalRow[] {
  const months = Math.round(input.years * MONTHS_PER_YEAR);
  return input.rates.map((rate) => ({
    ...rate,
    valueAtEnd: projectValue(input.startRs, input.monthlyRs, rate.yearlyPct, months),
    monthsToGoal: monthsToGoal(input.startRs, input.monthlyRs, rate.yearlyPct, input.goalRs),
    monthlyNeeded: requiredMonthly(input.startRs, rate.yearlyPct, input.goalRs, months),
  }));
}

// "4 years 3 months"
export function durationText(months: number | null): string {
  if (months === null) return 'not within 50 years';
  if (months === 0) return 'already there';
  const years = Math.floor(months / MONTHS_PER_YEAR);
  const rest = months % MONTHS_PER_YEAR;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} year${years === 1 ? '' : 's'}`);
  if (rest > 0) parts.push(`${rest} month${rest === 1 ? '' : 's'}`);
  return parts.join(' ');
}

export interface SavedGoal {
  goalRs: number;
  years: number;
  monthlyRs: number;
  expectedPct: number | null;
}

// One sentence for the weekly report and /goal: when you get there at the best-founded rate available.
export function goalSummaryLine(goal: SavedGoal, startRs: number, rates: GoalRate[]): string | null {
  const rate = rates.find((candidate) => candidate.label === 'Your real return so far') ?? rates[0];
  if (!rate) return null;
  const months = monthsToGoal(startRs, goal.monthlyRs, rate.yearlyPct, goal.goalRs);
  const goalText = `Rs ${Math.round(goal.goalRs).toLocaleString('en-LK')}`;
  const pace = `${rate.label.toLowerCase()} (${rate.yearlyPct.toFixed(1)}% a year)`;
  const targetMonths = Math.round(goal.years * MONTHS_PER_YEAR);
  let verdict = 'not within 50 years: save more or aim lower.';
  if (months !== null && months <= targetMonths) verdict = `in ${durationText(months)}: on track for your ${goal.years}-year plan.`;
  if (months !== null && months > targetMonths) {
    const needed = requiredMonthly(startRs, rate.yearlyPct, goal.goalRs, targetMonths);
    verdict = `in ${durationText(months)}: behind your ${goal.years}-year plan (you would need about Rs ${Math.round(needed).toLocaleString('en-LK')} a month).`;
  }
  return `Goal ${goalText}: at ${pace} you get there ${verdict}`;
}

// From the Performance tab's figures (null before tracking starts).
export function ratesFromPerformance(
  result: { portfolioPct: number; aspiPct: number | null; days: number } | null,
  tbillPct: number | null,
  expectedPct: number | null,
): GoalRate[] {
  return goalRates({
    expectedPct,
    yourPct: result ? annualisedPct(result.portfolioPct, result.days) : null,
    aspiPct: result ? annualisedPct(result.aspiPct, result.days) : null,
    tbillPct,
  });
}

// The rates worth comparing: what you typed, what you actually earned, the ASPI over the same time, and T-bills.
export function goalRates(options: { expectedPct: number | null; yourPct: number | null; aspiPct: number | null; tbillPct: number | null }): GoalRate[] {
  const rates: GoalRate[] = [];
  if (options.expectedPct !== null) rates.push({ label: 'Your expected return', yearlyPct: options.expectedPct });
  if (options.yourPct !== null) rates.push({ label: 'Your real return so far', yearlyPct: options.yourPct });
  if (options.aspiPct !== null) rates.push({ label: 'ASPI over the same time', yearlyPct: options.aspiPct });
  if (options.tbillPct !== null) rates.push({ label: 'T-bill (no risk)', yearlyPct: options.tbillPct });
  return rates;
}
