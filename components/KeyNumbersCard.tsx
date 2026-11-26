// Card: a stock's key numbers (P/E, P/BV, yield, ROE ...) compared with its sector.
import Link from 'next/link';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { explainKeyNumbers, SectorAverages } from '@/lib/fundamentals/explain';
import { correctReport, rereadReport } from '@/app/stocks/[symbol]/actions';
import SubmitButton from '@/components/SubmitButton';

export interface LatestReport {
  report_id: number;
  title: string;
  url: string;
  period_end: string | null;
  status: string;
  error: string | null;
  months: number | null;
  eps_cumulative: number | null;
  eps_cumulative_prior: number | null;
  nav_per_share: number | null;
}

export interface PriceRange {
  high52w: number | null;
  low52w: number | null;
  sharesIssued: number | null;
  betaSpsl: number | null;
}

const STATUS_TEXT: Record<string, string> = {
  listed: 'not read yet',
  pending: 'waiting to be read',
  ok: 'read by AI',
  manual: 'corrected by you',
  failed: 'AI could not read it',
  no_text: 'scanned PDF, no text to read',
};

function times(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}x`;
}

function billions(value: number | null): string {
  return value === null ? '-' : `Rs ${formatNumber(value / 1e9, 1)} bn`;
}

export function KeyNumbersCard({ row, sector, range, report }: { row: ScreenerRow; sector: SectorAverages; range: PriceRange; report: LatestReport | null }) {
  const numbers: [string, string][] = [
    ['Market cap', billions(row.marketCap)],
    ['P/E', times(row.pe)],
    ['P/BV', times(row.pbv)],
    ['EPS (last 12 months)', row.epsTtm === null ? '-' : `Rs ${formatNumber(row.epsTtm)}`],
    ['Book value per share', row.navPerShare === null ? '-' : `Rs ${formatNumber(row.navPerShare)}`],
    ['ROE', row.roePct === null ? '-' : `${formatNumber(row.roePct, 1)}%`],
    ['Profit growth', row.profitGrowthPct === null ? '-' : formatPercent(row.profitGrowthPct)],
    ['Revenue growth', row.revenueGrowthPct === null ? '-' : formatPercent(row.revenueGrowthPct)],
    ['Dividend yield', row.dividendYieldPct === null ? '-' : `${formatNumber(row.dividendYieldPct, 1)}%`],
    ['Debt / equity', times(row.debtToEquity)],
    ['52-week range', `${formatNumber(range.low52w)} - ${formatNumber(range.high52w)}`],
    ['Beta (ASPI / S&P SL20)', `${formatNumber(row.betaAspi)} / ${formatNumber(range.betaSpsl)}`],
    ['Shares issued', range.sharesIssued === null ? '-' : formatNumber(range.sharesIssued, 0)],
    ['Sector median P/E · P/BV', `${times(sector.medianPe)} · ${times(sector.medianPbv)}`],
  ];
  const explanations = explainKeyNumbers(row, sector);

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Key numbers</h2>
        <Link href={`/screener?sector=${encodeURIComponent(row.sector ?? '')}&sort=pe&dir=asc`} className="text-xs underline muted">
          Compare with its sector in the Screener
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-4">
        {numbers.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs muted">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {explanations.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">What this means</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {explanations.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {row.figuresSource === 'tradingview' && (
        <p className="text-xs muted">
          P/E, EPS, book value, ROE, growth and dividend yield: TradingView, updated {row.figuresUpdated}.
          {report && (
            <>
              {' '}
              Check them against the company&apos;s latest report:{' '}
              <a href={report.url} target="_blank" rel="noreferrer" className="underline">
                {report.title}
              </a>
            </>
          )}
        </p>
      )}
      {row.figuresSource !== 'tradingview' && !report && (
        <p className="text-xs muted">No figures yet: TradingView does not cover this stock and no quarterly report has been read yet.</p>
      )}
      {row.figuresSource !== 'tradingview' && report && (
        <div className="space-y-2 text-xs muted">
          <p>
            Source:{' '}
            <a href={report.url} target="_blank" rel="noreferrer" className="underline">
              {report.title}
            </a>{' '}
            ({STATUS_TEXT[report.status] ?? report.status}
            {report.error ? `: ${report.error}` : ''})
          </p>
          <details>
            <summary className="cursor-pointer">Numbers look wrong? Correct them</summary>
            <p className="mt-2">
              Open the report, find the Group column, and copy the basic earnings per share for the year so far, the same figure for last
              year, and the net assets per share.
            </p>
            <form action={correctReport} className="mt-2 grid gap-2 sm:grid-cols-4">
              <input type="hidden" name="report_id" value={report.report_id} />
              <input type="hidden" name="symbol" value={row.symbol} />
              <label>
                Months covered
                <select name="months" className="input" defaultValue={String(report.months ?? 3)}>
                  {[3, 6, 9, 12].map((months) => (
                    <option key={months} value={months}>
                      {months}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                EPS this year (Rs)
                <input name="eps_cumulative" className="input" defaultValue={report.eps_cumulative ?? ''} />
              </label>
              <label>
                EPS last year, same months
                <input name="eps_cumulative_prior" className="input" defaultValue={report.eps_cumulative_prior ?? ''} />
              </label>
              <label>
                Net assets per share (Rs)
                <input name="nav_per_share" className="input" defaultValue={report.nav_per_share ?? ''} />
              </label>
              <div className="sm:col-span-4">
                <SubmitButton pendingLabel="Saving...">Save numbers</SubmitButton>
              </div>
            </form>
            <form action={rereadReport} className="mt-2">
              <input type="hidden" name="report_id" value={report.report_id} />
              <input type="hidden" name="symbol" value={row.symbol} />
              <SubmitButton pendingLabel="Queueing...">Ask the AI to read it again</SubmitButton>
            </form>
          </details>
        </div>
      )}
    </section>
  );
}
