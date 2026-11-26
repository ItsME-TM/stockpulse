// Compare page (/compare?a=JKH&b=HAYL): key numbers, returns over the same periods and both price lines on one chart.
import Form from 'next/form';
import Link from 'next/link';
import { getCurrentUser } from '@/lib/db/session';
import { addDays, todaySLT } from '@/lib/dates';
import { getLatestAnalyses } from '@/lib/db/queries';
import { loadScreenerRows } from '@/lib/risk/load';
import { findStockRow } from '@/lib/fundamentals/screener';
import { compareLines, indexedSeries, returnLines } from '@/lib/fundamentals/compare';
import { loadAspi, loadCloses } from '@/lib/performance/load';
import { SIGNAL_LABELS } from '@/lib/notify/explain';
import ReturnsChart from '@/components/ReturnsChart';
import FilterSubmitButton from '@/components/FilterSubmitButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Compare' };

const HISTORY_DAYS = 380; // a year of trading days plus holidays

function signalText(signal: string | undefined): string {
  if (!signal) return 'no signal yet';
  return SIGNAL_LABELS[signal] ?? signal;
}

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const params = await searchParams;
  const { client } = await getCurrentUser();
  const rows = await loadScreenerRows();
  const first = params.a ? findStockRow(rows, params.a) : undefined;
  const second = params.b ? findStockRow(rows, params.b) : undefined;
  const unknown = [params.a && !first ? params.a : null, params.b && !second ? params.b : null].filter(Boolean);

  const form = (
    <Form action="/compare" className="card grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <input name="a" className="input" placeholder="First stock (JKH)" defaultValue={params.a ?? ''} required aria-label="First stock" />
      <input name="b" className="input" placeholder="Second stock (HAYL)" defaultValue={params.b ?? ''} required aria-label="Second stock" />
      <FilterSubmitButton pendingLabel="Comparing...">Compare</FilterSubmitButton>
    </Form>
  );

  const header = (
    <div>
      <h1 className="page-title">Compare two stocks</h1>
      <p className="mt-1 text-sm muted">Key numbers, returns over the same periods and both prices on one chart, so you can pick between two ideas.</p>
    </div>
  );

  if (!first || !second) {
    return (
      <div className="space-y-6">
        {header}
        {form}
        {unknown.length > 0 && <p className="text-sm text-down">Unknown symbol: {unknown.join(', ')}.</p>}
      </div>
    );
  }

  const since = addDays(todaySLT(), -HISTORY_DAYS);
  const [closes, aspi, { latest }] = await Promise.all([
    loadCloses(client, [first.id, second.id], since),
    loadAspi(client, since),
    getLatestAnalyses(client, [first.id, second.id]),
  ]);
  const seriesA = closes.get(first.id) ?? [];
  const seriesB = closes.get(second.id) ?? [];
  const points = indexedSeries(seriesA, seriesB, aspi).map((point) => ({ date: point.date, portfolioPct: point.aPct, aspiPct: point.aspiPct, tbillPct: point.bPct }));

  return (
    <div className="space-y-6">
      {header}
      {form}

      <section className="card">
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell" />
                {[first, second].map((stock) => (
                  <th key={stock.id} className="table-cell text-right">
                    <Link href={`/stocks/${encodeURIComponent(stock.symbol)}`} className="text-sm font-semibold underline" style={{ color: 'var(--ink)' }}>
                      {stock.symbol}
                    </Link>
                    <span className="block font-normal">{stock.sector ?? ''}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="row-hover">
                <td className="table-cell">AI signal</td>
                <td className="table-cell text-right">{signalText(latest.get(first.id)?.signal)}</td>
                <td className="table-cell text-right">{signalText(latest.get(second.id)?.signal)}</td>
              </tr>
              {compareLines(first, second).map((line) => (
                <tr key={line.label} className="row-hover">
                  <td className="table-cell" title={line.hint}>
                    {line.label}
                    <span className="block text-xs muted">{line.hint}</span>
                  </td>
                  <td className="table-cell text-right">{line.a}</td>
                  <td className="table-cell text-right">{line.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Returns</h2>
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Over</th>
                <th className="table-cell text-right">{first.symbol}</th>
                <th className="table-cell text-right">{second.symbol}</th>
                <th className="table-cell text-right">ASPI</th>
              </tr>
            </thead>
            <tbody>
              {returnLines(seriesA, seriesB, aspi).map((line) => (
                <tr key={line.label} className="row-hover">
                  <td className="table-cell">{line.label}</td>
                  <td className="table-cell text-right">{line.a}</td>
                  <td className="table-cell text-right">{line.b}</td>
                  <td className="table-cell text-right">{line.aspi}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ReturnsChart
          points={points}
          labels={{ portfolioPct: first.symbol.split('.')[0], aspiPct: 'ASPI', tbillPct: second.symbol.split('.')[0] }}
          ariaLabel={`${first.symbol} compared with ${second.symbol} and the ASPI`}
        />
        <p className="text-xs muted">Price change only (dividends not included), from the first day both have a price in the last year.</p>
      </section>
    </div>
  );
}
