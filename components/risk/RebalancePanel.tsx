// Risk page panel: what to buy or sell to get back to your target weights.
import { formatNumber } from '@/lib/db/queries';
import { MIN_DRIFT_POINTS, MIN_REBALANCE_TRADE_RS, RebalancePlan } from '@/lib/risk/sizing';
import { saveTargets } from '@/app/risk/actions';
import SubmitButton from '@/components/SubmitButton';

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

function ActionText({ action, shares }: { action: string; shares: number }) {
  if (action === 'buy') return <span className="font-semibold text-up">Buy {formatNumber(shares, 0)}</span>;
  if (action === 'sell') return <span className="font-semibold text-down">Sell {formatNumber(shares, 0)}</span>;
  return <span className="muted">-</span>;
}

function cashSentence(plan: RebalancePlan): string {
  if (plan.buysRs === 0 && plan.sellsRs === 0) return 'Nothing to do: every holding with a target is close enough to it.';
  const fees = `fees about ${rupees(plan.feesRs)}`;
  if (plan.newMoneyRs > 0) return `Sells ${rupees(plan.sellsRs)}, buys ${rupees(plan.buysRs)} (${fees}): you would need about ${rupees(plan.newMoneyRs)} of new money.`;
  return `Sells ${rupees(plan.sellsRs)}, buys ${rupees(plan.buysRs)} (${fees}): this frees about ${rupees(-plan.newMoneyRs)} in cash.`;
}

// Set a target weight per holding; the plan says what to buy or sell to get back to it.
export function RebalancePanel({ plan }: { plan: RebalancePlan }) {
  const hasTargets = plan.lines.some((line) => line.targetPct !== null);
  return (
    <section id="rebalance" className="card space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-semibold">Rebalance to your targets</h2>
        <p className="text-sm muted">
          Pick the share of your portfolio you want in each stock. Winners grow past their target over time; trimming them back and adding to
          the laggards keeps your risk where you chose it. Trades under {rupees(MIN_REBALANCE_TRADE_RS)} or within {MIN_DRIFT_POINTS} point of the
          target are skipped (fees would eat them).
        </p>
      </div>
      <form action={saveTargets} className="space-y-3">
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Stock</th>
                <th className="table-cell text-right">Now</th>
                <th className="table-cell text-right">Target %</th>
                <th className="table-cell text-right">To do</th>
                <th className="table-cell text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {plan.lines.map((line) => (
                <tr key={line.stockId} className="row-hover">
                  <td className="table-cell font-medium">{line.symbol}</td>
                  <td className="table-cell text-right">{formatNumber(line.weightPct, 1)}%</td>
                  <td className="table-cell text-right">
                    <input
                      name={`target_${line.stockId}`}
                      type="number"
                      step="any"
                      min="0"
                      max="100"
                      className="input w-20 text-right"
                      defaultValue={line.targetPct ?? ''}
                      aria-label={`Target % for ${line.symbol}`}
                    />
                  </td>
                  <td className="table-cell text-right">
                    <ActionText action={line.action} shares={line.shares} />
                  </td>
                  <td className="table-cell text-right">{line.amountRs > 0 ? rupees(line.amountRs) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">
            {hasTargets ? cashSentence(plan) : 'No targets yet. Blank = no target (that holding is left as it is).'}
            {hasTargets && (
              <span className="block text-xs muted">
                Targets add up to {formatNumber(plan.targetsTotalPct, 0)}%; holdings without a target are {formatNumber(plan.untargetedPct, 0)}%.
              </span>
            )}
          </p>
          <SubmitButton variant="primary" pendingLabel="Saving...">
            Save targets
          </SubmitButton>
        </div>
      </form>
    </section>
  );
}
