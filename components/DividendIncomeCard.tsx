// Card: expected dividend income for the next 12 months, by month (Portfolio page).
import { formatNumber } from '@/lib/db/queries';
import { DIVIDEND_TAX_PCT, IncomePlan, xdSentence } from '@/lib/events/income';
import type { ReceivedMonth } from '@/lib/events/received';

const RECEIVED_COLOR = '#00a888'; // dataviz slot 3: kept apart from the blue of the months ahead

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function rupees(value: number): string {
  return `Rs ${formatNumber(value, 0)}`;
}

function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
}

const STEADY_TEXT: Record<string, string> = {
  'every year': 'every year',
  'most years': 'most years',
  irregular: 'now and then',
  none: 'no dividend seen',
};

// Last 12 months received (from your dividend records), the next 12 (declared + last year's repeated), yield on cost
// and how steadily each company pays. Both rows of bars share one scale so they can be compared.
export function DividendIncomeCard({ plan, received = [] }: { plan: IncomePlan; received?: ReceivedMonth[] }) {
  const receivedTotal = received.reduce((sum, month) => sum + month.amountRs, 0);
  const biggest = Math.max(1, ...plan.months.map((month) => month.announcedRs + month.expectedRs), ...received.map((month) => month.amountRs));
  const xd = xdSentence(plan.xdDrop);
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{receivedTotal > 0 ? 'Dividend income' : 'Dividend income, next 12 months'}</h2>
        <span className="text-sm">
          {receivedTotal > 0 ? 'next 12 months ' : ''}about <span className="font-semibold">{rupees(plan.nextYearRs)}</span>{' '}
          <span className="muted">
            ({rupees(plan.nextYearAfterTaxRs)} after {DIVIDEND_TAX_PCT}% tax)
          </span>
        </span>
      </div>
      {receivedTotal > 0 && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">Received, last 12 months</span>
            <span>
              <span className="font-semibold">{rupees(receivedTotal)}</span> <span className="text-xs muted">after tax, from your dividend records</span>
            </span>
          </div>
          <div className="flex h-28 items-end gap-1" role="img" aria-label="Dividends received per month">
            {received.map((month) => (
              <div key={month.month} className="flex flex-1 flex-col items-center gap-1" title={`${monthLabel(month.month)}: ${rupees(month.amountRs)} received`}>
                <div className="flex w-full flex-col justify-end" style={{ height: '5.5rem' }}>
                  {month.amountRs > 0 && <div className="w-full rounded-t" style={{ height: `${(month.amountRs / biggest) * 100}%`, background: RECEIVED_COLOR }} />}
                </div>
                <span className="text-[10px] muted">{monthLabel(month.month)}</span>
              </div>
            ))}
          </div>
          <div className="pt-1 text-sm font-medium">Coming, next 12 months</div>
        </div>
      )}
      <div className="flex h-28 items-end gap-1" role="img" aria-label="Expected dividend income per month">
        {plan.months.map((month) => {
          const total = month.announcedRs + month.expectedRs;
          return (
            <div key={month.month} className="flex flex-1 flex-col items-center gap-1" title={`${monthLabel(month.month)}: ${rupees(month.announcedRs)} declared, ${rupees(month.expectedRs)} expected`}>
              <div className="flex w-full flex-col justify-end" style={{ height: '5.5rem' }}>
                {month.expectedRs > 0 && <div className="w-full rounded-t bg-blue-500/40" style={{ height: `${(month.expectedRs / biggest) * 100}%` }} />}
                {month.announcedRs > 0 && (
                  <div className={`w-full bg-blue-600 ${month.expectedRs > 0 ? '' : 'rounded-t'}`} style={{ height: `${(month.announcedRs / biggest) * 100}%` }} />
                )}
              </div>
              <span className="text-[10px] muted">{monthLabel(month.month)}</span>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-4 text-xs muted" aria-label="Legend">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm bg-blue-600" /> declared by the company
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm bg-blue-500/40" /> expected: last year&apos;s dividend, repeated
        </span>
      </div>

      {plan.stocks.length > 0 && (
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Stock</th>
                <th className="table-cell text-right">Last 12 months / share</th>
                <th className="table-cell text-right">Yield on what you paid</th>
                <th className="table-cell text-right">Yield at today&apos;s price</th>
                <th className="table-cell">Pays</th>
              </tr>
            </thead>
            <tbody>
              {plan.stocks.map((stock) => (
                <tr key={stock.stockId} className="row-hover">
                  <td className="table-cell font-medium">{stock.symbol}</td>
                  <td className="table-cell text-right">Rs {formatNumber(stock.lastYearPerShare)}</td>
                  <td className="table-cell text-right">{stock.yieldOnCostPct === null ? '-' : `${formatNumber(stock.yieldOnCostPct, 1)}%`}</td>
                  <td className="table-cell text-right">{stock.currentYieldPct === null ? '-' : `${formatNumber(stock.currentYieldPct, 1)}%`}</td>
                  <td className="table-cell">
                    {STEADY_TEXT[stock.steadiness]} ({stock.yearsPaid} of {stock.yearsChecked} years)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {xd && <p className="text-sm">{xd}</p>}
      <p className="text-xs muted">
        From CSE dividend announcements (the events job reads three years). &quot;Expected&quot; assumes each company repeats last
        year&apos;s dividend, which is never guaranteed.
      </p>
    </section>
  );
}
