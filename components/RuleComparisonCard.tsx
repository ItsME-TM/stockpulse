// Card (Backtest page): old signal rules vs the learned ones, tested on the newest signals the learning never saw.
import { RuleComparison } from '@/lib/scoring/validate';
import { formatNumber } from '@/lib/db/queries';
import { MIN_TEST_SIGNALS, TRAIN_SHARE } from '@/lib/scoring/validate';

function pct(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value * 100, 0)}%`;
}

function signed(value: number | null): string {
  if (value === null) return '-';
  return `${value > 0 ? '+' : ''}${formatNumber(value, 2)}%`;
}

export function RuleComparisonCard({ comparison }: { comparison: RuleComparison | null }) {
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Are the signals getting better?</h2>
        <p className="text-sm muted">
          The signal rules tune themselves from past results. To check that this helps, the app learns only from the older{' '}
          {Math.round(TRAIN_SHARE * 100)}% of scored signals, then applies the old fixed rules and the learned rules to the newest{' '}
          {Math.round((1 - TRAIN_SHARE) * 100)}%, which the learning never saw. Both are graded the same way: against the ASPI over 5 trading days.
        </p>
      </div>
      {!comparison ? (
        <p className="text-sm muted">
          Not enough scored signals yet: the check needs at least {MIN_TEST_SIGNALS} in the newest part ({Math.ceil(MIN_TEST_SIGNALS / (1 - TRAIN_SHARE))}{' '}
          in all). Signals are scored 5 trading days after they are made.
        </p>
      ) : (
        <>
          <p className="text-sm">
            <span className="font-semibold">
              {comparison.testFrom} to {comparison.testTo} ({comparison.testCases} signals, learned from {comparison.trainCases} older ones):
            </span>{' '}
            {comparison.verdict}
          </p>
          <div className="table-scroll">
            <table className="w-full">
              <thead>
                <tr className="text-xs muted">
                  <th className="table-cell">Rules</th>
                  <th className="table-cell text-right">Right</th>
                  <th className="table-cell text-right">BUYs</th>
                  <th className="table-cell text-right">BUYs vs ASPI</th>
                  <th className="table-cell text-right">SELLs</th>
                  <th className="table-cell text-right">SELLs vs ASPI</th>
                  <th className="table-cell text-right">BUY - SELL gap</th>
                </tr>
              </thead>
              <tbody>
                {comparison.rules.map((rule) => (
                  <tr key={rule.label} className="row-hover">
                    <td className="table-cell">{rule.label}</td>
                    <td className="table-cell text-right font-medium">{pct(rule.hitRate)}</td>
                    <td className="table-cell text-right">{rule.buys}</td>
                    <td className="table-cell text-right">{signed(rule.buyExcess)}</td>
                    <td className="table-cell text-right">{rule.sells}</td>
                    <td className="table-cell text-right">{signed(rule.sellExcess)}</td>
                    <td className="table-cell text-right">{signed(rule.spread)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs muted">
            Old rules: 45% chart, 35% news, 20% market mood, AI nudge at full size, BUY / SELL at ±20. New rules: learned weights including company facts,
            the AI nudge scaled per model, and learned BUY / SELL levels. A good BUY has a positive average return vs the ASPI, a good SELL a negative one.
            &quot;Always HOLD&quot; shows how often doing nothing would have been graded right. Company facts exist only on newer signals; older ones count
            them as neutral.
          </p>
        </>
      )}
    </section>
  );
}
