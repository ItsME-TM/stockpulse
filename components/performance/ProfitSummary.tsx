// Performance page section: realised profit per stock, fees and dividends.
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { RealizedSummary } from '@/lib/performance/realized';

const SELLS_SHOWN = 10;

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

function profitClass(value: number): string {
  if (value > 0) return 'text-up';
  if (value < 0) return 'text-down';
  return '';
}

export const EXPORTS = [
  { kind: 'trades', label: 'Trades' },
  { kind: 'journal', label: 'Journal' },
  { kind: 'holdings', label: 'Holdings' },
];

// Money actually made (sells and dividends) vs paper profit still in your holdings, per year, plus CSV backups.
export function ProfitSummary({ summary, unrealized }: { summary: RealizedSummary; unrealized: number }) {
  const anyEstimated = summary.sells.some((sell) => sell.estimated);
  return (
    <section id="profit" className="card space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-semibold">Profit: banked vs on paper</h2>
        <p className="text-sm muted">Banked = sells (after fees, against what the shares cost you) and dividends. On paper = what your holdings would make if sold today.</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-4">
        <div>
          <dt className="text-xs muted">Banked from sells</dt>
          <dd className={`font-medium ${profitClass(summary.realizedRs)}`}>{rupees(summary.realizedRs)}</dd>
        </div>
        <div>
          <dt className="text-xs muted">Dividends received</dt>
          <dd className="font-medium">{rupees(summary.dividendsRs)}</dd>
        </div>
        <div>
          <dt className="text-xs muted">On paper (not sold)</dt>
          <dd className={`font-medium ${profitClass(unrealized)}`}>{rupees(unrealized)}</dd>
        </div>
        <div>
          <dt className="text-xs muted">Fees paid</dt>
          <dd className="font-medium">{rupees(summary.feesRs)}</dd>
        </div>
      </dl>

      {summary.years.length > 0 && (
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Year</th>
                <th className="table-cell text-right">Banked from sells</th>
                <th className="table-cell text-right">Dividends</th>
                <th className="table-cell text-right">Fees</th>
                <th className="table-cell text-right">Sells</th>
              </tr>
            </thead>
            <tbody>
              {summary.years.map((year) => (
                <tr key={year.year} className="row-hover">
                  <td className="table-cell">{year.year}</td>
                  <td className={`table-cell text-right ${profitClass(year.realizedRs)}`}>{rupees(year.realizedRs)}</td>
                  <td className="table-cell text-right">{rupees(year.dividendsRs)}</td>
                  <td className="table-cell text-right">{rupees(year.feesRs)}</td>
                  <td className="table-cell text-right">{year.sells}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {summary.sells.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer muted">Each sell ({summary.sells.length})</summary>
          <ul className="mt-2 space-y-1">
            {summary.sells.slice(0, SELLS_SHOWN).map((sell) => (
              <li key={sell.transactionId}>
                {sell.tradeDate} · {sell.symbol}: sold {formatNumber(sell.quantity, 0)} at Rs {formatNumber(sell.price)} (cost Rs {formatNumber(sell.costPerShare)}) →{' '}
                <span className={profitClass(sell.profitRs)}>
                  {rupees(sell.profitRs)} ({formatPercent(sell.profitPct)})
                </span>
                {sell.estimated ? ' *' : ''}
              </li>
            ))}
          </ul>
          {anyEstimated && <p className="mt-1 text-xs muted">* cost worked out from the trade history (recorded before cost tracking was added).</p>}
        </details>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm" style={{ borderColor: 'var(--line)' }}>
        <span className="muted">Download as CSV (opens in Excel / Google Sheets):</span>
        {EXPORTS.map((item) => (
          <a key={item.kind} href={`/api/export?kind=${item.kind}`} className="btn" download>
            {item.label}
          </a>
        ))}
      </div>
    </section>
  );
}
