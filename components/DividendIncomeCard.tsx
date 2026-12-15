// Card: expected dividend income for the next 12 months, by month (Portfolio page).
import { formatNumber } from '@/lib/db/queries';
import { DIVIDEND_TAX_PCT, IncomePlan, xdSentence } from '@/lib/events/income';
import type { ReceivedMonth } from '@/lib/events/received';
import { niceScale, NiceScale, rupeeTick } from '@/components/chartAxis';

const RECEIVED_COLOR = '#00a888'; // dataviz slot 3: kept apart from the blue of the months ahead

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function rupees(value: number): string {
  return `Rs ${formatNumber(value, 0)}`;
}

function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
}

const BAR_AREA_PX = 88; // height of the bars' plot area

// A row of monthly bars with a rupee scale on the right: grid lines at round steps behind the bars, month names under them.
function MonthBars({ months, scale, ariaLabel }: { months: { key: string; label: string; title: string; parts: { px: number; className?: string; color?: string; round: boolean }[] }[]; scale: NiceScale; ariaLabel: string }) {
  const biggest = scale.high;
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1" role="img" aria-label={ariaLabel}>
        <div className="relative flex items-end gap-1" style={{ height: BAR_AREA_PX }}>
          {scale.ticks.map((value) => (
            <div
              key={value}
              className="pointer-events-none absolute inset-x-0"
              style={{ bottom: (value / biggest) * BAR_AREA_PX, height: 1, background: value === 0 ? 'var(--muted)' : 'var(--line)' }}
              aria-hidden="true"
            />
          ))}
          {months.map((month) => (
            <div key={month.key} className="relative flex h-full flex-1 flex-col justify-end" title={month.title}>
              {month.parts.map((part, index) =>
                part.px > 0 ? <div key={index} className={`w-full ${part.round ? 'rounded-t' : ''} ${part.className ?? ''}`} style={{ height: part.px, background: part.color }} /> : null,
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1">
          {months.map((month) => (
            <span key={month.key} className="flex-1 truncate text-center text-[10px] muted">
              {month.label}
            </span>
          ))}
        </div>
      </div>
      <div className="relative w-16 shrink-0 text-[10px] leading-none tabular-nums muted" style={{ height: BAR_AREA_PX }} aria-hidden="true">
        {scale.ticks.map((value) => (
          <span key={value} className="absolute left-0 whitespace-nowrap" style={{ top: Math.min(BAR_AREA_PX - 10, Math.max(0, BAR_AREA_PX - (value / biggest) * BAR_AREA_PX - 5)) }}>
            {value === 0 ? 'Rs 0' : rupeeTick(value, scale.step, biggest)}
          </span>
        ))}
      </div>
    </div>
  );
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
  const largest = Math.max(1, ...plan.months.map((month) => month.announcedRs + month.expectedRs), ...received.map((month) => month.amountRs));
  // One round-number rupee scale for both rows, so received and coming months compare at a glance.
  const scale = niceScale(0, largest, 3);
  const px = (value: number) => (value > 0 ? Math.max(2, (value / scale.high) * BAR_AREA_PX) : 0);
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
          <MonthBars
            ariaLabel="Dividends received per month"
            scale={scale}
            months={received.map((month) => ({
              key: month.month,
              label: monthLabel(month.month),
              title: `${monthLabel(month.month)}: ${rupees(month.amountRs)} received`,
              parts: [{ px: px(month.amountRs), color: RECEIVED_COLOR, round: true }],
            }))}
          />
          <div className="pt-1 text-sm font-medium">Coming, next 12 months</div>
        </div>
      )}
      <MonthBars
        ariaLabel="Expected dividend income per month"
        scale={scale}
        months={plan.months.map((month) => ({
          key: month.month,
          label: monthLabel(month.month),
          title: `${monthLabel(month.month)}: ${rupees(month.announcedRs)} declared, ${rupees(month.expectedRs)} expected`,
          parts: [
            { px: px(month.expectedRs), className: 'bg-blue-500/40', round: true },
            { px: px(month.announcedRs), className: 'bg-blue-600', round: month.expectedRs <= 0 },
          ],
        }))}
      />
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
