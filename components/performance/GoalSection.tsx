// Performance page section: wealth goal, needed return and a year-by-year path.
import { formatNumber } from '@/lib/db/queries';
import { durationText, GoalRate, goalPlan, goalSummaryLine, SavedGoal } from '@/lib/performance/goal';
import { saveGoal } from '@/app/performance/actions';
import SubmitButton from '@/components/SubmitButton';
import GoalConfetti from '@/components/GoalConfetti';

function rupees(value: number): string {
  return `Rs ${formatNumber(value, 0)}`;
}

// Your wealth goal: where your saving and returns take you, compared at several yearly returns.
export function GoalSection({ goal, startRs, startNote, rates }: { goal: SavedGoal | null; startRs: number; startNote: string; rates: GoalRate[] }) {
  const rows = goal ? goalPlan({ startRs, monthlyRs: goal.monthlyRs, goalRs: goal.goalRs, years: goal.years, rates }) : [];
  const summary = goal ? goalSummaryLine(goal, startRs, rates) : null;
  const reached = goal !== null && goal.goalRs > 0 && startRs >= goal.goalRs;
  return (
    <section id="goal" className="card relative space-y-3 scroll-mt-4">
      {goal && reached && <GoalConfetti goalRs={goal.goalRs} />}
      <div>
        <h2 className="font-semibold">Wealth goal</h2>
        <p className="text-sm muted">
          Set where you want to get to. Starting from {rupees(startRs)} ({startNote}), it shows when you reach it at your real return, the market&apos;s
          and T-bills&apos;. Before tax and inflation.
        </p>
      </div>
      <form action={saveGoal} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <input name="goal_rs" type="number" step="any" min="1" className="input" placeholder="Goal (Rs)" defaultValue={goal?.goalRs ?? ''} required aria-label="Goal in rupees" />
        <input name="goal_years" type="number" step="any" min="1" max="50" className="input" placeholder="In years" defaultValue={goal?.years ?? ''} required aria-label="Years" />
        <input name="goal_monthly_rs" type="number" step="any" min="0" className="input" placeholder="Add each month (Rs)" defaultValue={goal?.monthlyRs ?? ''} aria-label="Monthly saving" />
        <input
          name="goal_expected_pct"
          type="number"
          step="any"
          min="0"
          max="50"
          className="input"
          placeholder="Expected return % (optional)"
          defaultValue={goal?.expectedPct ?? ''}
          aria-label="Expected yearly return"
        />
        <SubmitButton variant="primary" pendingLabel="Saving...">
          Save goal
        </SubmitButton>
      </form>

      {goal && rows.length === 0 && (
        <p className="text-sm muted">Add an expected return, set the T-bill rate, or track for 3 months to compare real returns.</p>
      )}
      {goal && reached && <p className="text-sm font-semibold text-up">You&apos;ve reached your goal of {rupees(goal.goalRs)}.</p>}
      {summary && <p className="text-sm font-medium">{summary}</p>}
      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">At</th>
                <th className="table-cell text-right">Yearly return</th>
                <th className="table-cell text-right">After {goal?.years} years</th>
                <th className="table-cell text-right">Goal reached in</th>
                <th className="table-cell text-right">Monthly needed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="row-hover">
                  <td className="table-cell">{row.label}</td>
                  <td className="table-cell text-right">{formatNumber(row.yearlyPct, 1)}%</td>
                  <td className="table-cell text-right">{rupees(row.valueAtEnd)}</td>
                  <td className="table-cell text-right">{durationText(row.monthsToGoal)}</td>
                  <td className="table-cell text-right">{rupees(row.monthlyNeeded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs muted">Real returns appear after 3 months of tracking; shorter periods turned into a yearly figure mislead.</p>
    </section>
  );
}
