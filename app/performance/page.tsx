// Performance page (/performance): your return vs the ASPI and T-bills, real (after inflation / USD) returns, trades, journal, goal and imports.
import Link from 'next/link';
import FlashMessage from '@/components/FlashMessage';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { todaySLT } from '@/lib/dates';
import { loadPerformance, TransactionView } from '@/lib/performance/load';
import { PerformanceResult } from '@/lib/performance/returns';
import ReturnsChart from '@/components/ReturnsChart';
import { JournalSection } from '@/components/performance/JournalSection';
import { GoalSection } from '@/components/performance/GoalSection';
import { ratesFromPerformance } from '@/lib/performance/goal';
import { realizedSummary, taxYearOf, taxYearRows, unrealizedRs } from '@/lib/performance/realized';
import { ProfitSummary } from '@/components/performance/ProfitSummary';
import { getLastCloses } from '@/lib/db/queries';
import { loadOtherAssets } from '@/lib/wealth/load';
import { summariseWealth } from '@/lib/wealth/wealth';
import { SupabaseClient } from '@supabase/supabase-js';
import SubmitButton from '@/components/SubmitButton';
import { deleteTrade, importTrades, recordTrade, restartTracking, saveInflationRate, saveTbillRate, startTracking } from './actions';
import { RealReturns } from '@/lib/performance/real';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Performance' };

const GOOD_TEXT = 'text-up';
const BAD_TEXT = 'text-down';
const CLOSE_CALL_POINTS = 0.25; // within this many % points counts as level

const KIND_LABEL: Record<TransactionView['kind'], string> = {
  opening: 'Start',
  buy: 'Buy',
  sell: 'Sell',
  dividend: 'Dividend',
  split: 'Split / bonus',
};

function changeClass(value: number | null): string {
  if (value === null || value === 0) return '';
  return value > 0 ? GOOD_TEXT : BAD_TEXT;
}

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

// "You are ahead of the ASPI by 1.2 points" in plain words.
function verdict(yours: number, other: number | null, name: string): string {
  if (other === null) return `No ${name} figure yet.`;
  const gap = yours - other;
  if (Math.abs(gap) < CLOSE_CALL_POINTS) return `About level with the ${name}.`;
  const position = gap > 0 ? 'Ahead of' : 'Behind';
  return `${position} the ${name} by ${formatNumber(Math.abs(gap), 2)} percentage points.`;
}

function ResultCard({ title, value, note, valueClass }: { title: string; value: string; note: string; valueClass: string }) {
  return (
    <div className="card">
      <div className="text-xs muted">{title}</div>
      <div className={`text-2xl font-bold ${valueClass}`}>{value}</div>
      <p className="mt-1 text-xs muted">{note}</p>
    </div>
  );
}

function RealCards({ real }: { real: RealReturns }) {
  const rupee = real.rupeeChangePct;
  let rupeeNote = 'No dollar rate saved yet (World prices job).';
  if (rupee !== null) rupeeNote = `The rupee ${rupee > 0 ? 'weakened' : 'strengthened'} ${formatNumber(Math.abs(rupee), 1)}% against the dollar since ${real.fxStartDate}.`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ResultCard
        title="After inflation (real return)"
        value={formatPercent(real.afterInflationPct)}
        valueClass={changeClass(real.afterInflationPct)}
        note={real.inflationPct === null ? 'Set the inflation rate below.' : `Prices rose about ${formatNumber(real.inflationPct, 1)}% over the same days: this is what your gain really buys.`}
      />
      <ResultCard title="In US dollars" value={formatPercent(real.usdPct)} valueClass={changeClass(real.usdPct)} note={rupeeNote} />
    </div>
  );
}

function ImportTradesForm() {
  return (
    <details className="card">
      <summary className="cursor-pointer font-semibold">Import trade history (CSV from ATrad)</summary>
      <form action={importTrades} className="mt-2 space-y-2">
        <p className="text-xs muted">
          Needs columns for date, symbol, buy/sell, quantity and price (fees or net amount optional; otherwise the usual 1.12% is used).
          Trades after tracking started are added in date order and update your holdings; ones already recorded or from before tracking
          are skipped, so importing the same file twice is safe.
        </p>
        <input className="input" name="file" type="file" accept=".csv,text/csv" />
        <textarea className="input" name="csv_text" rows={3} placeholder="...or paste CSV text here" />
        <SubmitButton variant="primary" pendingLabel="Importing...">
          Import trades
        </SubmitButton>
      </form>
    </details>
  );
}

function InflationForm({ rate }: { rate: number | null }) {
  return (
    <form action={saveInflationRate} className="card space-y-2">
      <h2 className="font-semibold">Inflation</h2>
      <p className="text-xs muted">
        The latest yearly inflation (CCPI, year on year) from the Department of Census and Statistics or CBSL. Update it once a month; it
        turns your return into a real return.
      </p>
      <div className="flex gap-2">
        <input name="inflation_rate_pct" type="number" step="any" className="input" placeholder="Yearly %, e.g. 5.2" defaultValue={rate ?? ''} required />
        <SubmitButton variant="primary" pendingLabel="Saving...">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}

function Results({ result }: { result: PerformanceResult }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <ResultCard title="Your return" value={formatPercent(result.portfolioPct)} valueClass={changeClass(result.portfolioPct)} note={`Since ${result.startDate} (${result.days} days), dividends included.`} />
        <ResultCard title="ASPI" value={formatPercent(result.aspiPct)} valueClass={changeClass(result.aspiPct)} note={verdict(result.portfolioPct, result.aspiPct, 'market')} />
        <ResultCard
          title="T-bill"
          value={formatPercent(result.tbillPct)}
          valueClass={changeClass(result.tbillPct)}
          note={result.tbillPct === null ? 'Set the T-bill rate below.' : verdict(result.portfolioPct, result.tbillPct, 'risk-free T-bill')}
        />
      </div>
      <section className="card">
        <h2 className="mb-2 font-semibold">Since you started tracking</h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-5">
          <div>
            <dt className="text-xs muted">Put in</dt>
            <dd className="font-medium">{rupees(result.invested)}</dd>
          </div>
          <div>
            <dt className="text-xs muted">Taken out (sales)</dt>
            <dd className="font-medium">{rupees(result.withdrawn)}</dd>
          </div>
          <div>
            <dt className="text-xs muted">Dividends</dt>
            <dd className="font-medium">{rupees(result.dividends)}</dd>
          </div>
          <div>
            <dt className="text-xs muted">Value now</dt>
            <dd className="font-medium">{rupees(result.currentValue)}</dd>
          </div>
          <div>
            <dt className="text-xs muted">Gain</dt>
            <dd className={`font-semibold ${changeClass(result.gainRs)}`}>{rupees(result.gainRs)}</dd>
          </div>
        </dl>
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">You vs the market vs T-bills</h2>
        <ReturnsChart points={result.points} />
        <details>
          <summary className="cursor-pointer text-xs muted">Show as a table</summary>
          <div className="table-scroll mt-2 max-h-72 overflow-y-auto">
            <table className="sticky-head w-full">
              <thead>
                <tr className="text-xs muted">
                  <th className="table-cell">Date</th>
                  <th className="table-cell text-right">Value</th>
                  <th className="table-cell text-right">You</th>
                  <th className="table-cell text-right">ASPI</th>
                  <th className="table-cell text-right">T-bill</th>
                </tr>
              </thead>
              <tbody>
                {[...result.points].reverse().map((point) => (
                  <tr key={point.date} className="row-hover">
                    <td className="table-cell">{point.date}</td>
                    <td className="table-cell text-right">{rupees(point.value)}</td>
                    <td className="table-cell text-right">{formatPercent(point.portfolioPct)}</td>
                    <td className="table-cell text-right">{formatPercent(point.aspiPct)}</td>
                    <td className="table-cell text-right">{formatPercent(point.tbillPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </>
  );
}

function TradeForm() {
  return (
    <form action={recordTrade} className="card space-y-2">
      <h2 className="font-semibold">Record a trade</h2>
      <p className="text-xs muted">
        Buys and sells also update your holding on the Portfolio page. Fees: brokerage plus CSE/SEC levies from your contract note
        (roughly 1.1% of the trade value for most trades).
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        <select name="kind" className="input" defaultValue="buy">
          <option value="buy">Buy</option>
          <option value="sell">Sell</option>
          <option value="dividend">Dividend received</option>
        </select>
        <input name="symbol" className="input" placeholder="Symbol (JKH)" required />
        <input name="trade_date" type="date" className="input" defaultValue={todaySLT()} />
        <input name="quantity" type="number" step="any" min="0" className="input" placeholder="Shares (buy/sell)" />
        <input name="price" type="number" step="any" min="0" className="input" placeholder="Price per share (buy/sell)" />
        <input name="fees" type="number" step="any" min="0" className="input" placeholder="Fees in Rs (buy/sell)" />
        <input name="amount" type="number" step="any" min="0" className="input" placeholder="Dividend received, total Rs" />
        <input name="target_price" type="number" step="any" min="0" className="input" placeholder="Target price (where you expect it to go)" />
        <input name="stop_price" type="number" step="any" min="0" className="input" placeholder="Price that proves you wrong" />
        <input name="notes" className="input sm:col-span-3" placeholder="Why are you buying or selling? (goes into your journal)" />
      </div>
      <SubmitButton variant="primary" pendingLabel="Saving...">
        Save trade
      </SubmitButton>
    </form>
  );
}

function TbillForm({ rate }: { rate: number | null }) {
  return (
    <form action={saveTbillRate} className="card space-y-2">
      <h2 className="font-semibold">T-bill rate to beat</h2>
      <p className="text-xs muted">
        The 1-year (364-day) T-bill yield from the latest CBSL weekly auction. It fills in by itself every morning from the auction news,
        so a rate you type here lasts until the next auction. This is what your money would have earned with no risk; it is compared
        before tax.
      </p>
      <div className="flex gap-2">
        <input name="tbill_rate_pct" type="number" step="any" min="0" className="input" placeholder="Yearly %, e.g. 8.5" defaultValue={rate ?? ''} required />
        <SubmitButton variant="primary" pendingLabel="Saving...">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}

function History({ transactions }: { transactions: TransactionView[] }) {
  return (
    <section className="card">
      <h2 className="mb-2 font-semibold">Trade history</h2>
      <div className="table-scroll">
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Date</th>
              <th className="table-cell">Type</th>
              <th className="table-cell">Stock</th>
              <th className="table-cell text-right">Shares</th>
              <th className="table-cell text-right">Price</th>
              <th className="table-cell text-right">Fees</th>
              <th className="table-cell text-right">Total</th>
              <th className="table-cell">Notes</th>
              <th className="table-cell" />
            </tr>
          </thead>
          <tbody>
            {transactions.map((row) => {
              const total = row.kind === 'dividend' ? (row.amount ?? 0) : (row.quantity ?? 0) * (row.price ?? 0);
              return (
                <tr key={row.id} className="row-hover">
                  <td className="table-cell whitespace-nowrap">{row.tradeDate}</td>
                  <td className="table-cell">{KIND_LABEL[row.kind]}</td>
                  <td className="table-cell">
                    <Link href={`/stocks/${encodeURIComponent(row.symbol)}`} className="hover:underline">
                      {row.symbol}
                    </Link>
                  </td>
                  <td className="table-cell text-right">{formatNumber(row.quantity, 0)}</td>
                  <td className="table-cell text-right">{formatNumber(row.price)}</td>
                  <td className="table-cell text-right">{row.fees ? formatNumber(row.fees) : '-'}</td>
                  <td className="table-cell text-right">{rupees(total)}</td>
                  <td className="table-cell max-w-[12rem] truncate text-xs muted" title={row.notes ?? undefined}>
                    {row.notes}
                  </td>
                  <td className="table-cell">
                    {row.kind !== 'opening' && (
                      <form action={deleteTrade}>
                        <input type="hidden" name="id" value={row.id} />
                        <SubmitButton
                          pendingLabel="Deleting..."
                          ariaLabel={`Delete ${KIND_LABEL[row.kind]} ${row.symbol}`}
                          confirmMessage={`Delete this ${KIND_LABEL[row.kind].toLowerCase()} of ${row.symbol}? Its effect on your holding is undone.`}
                        >
                          Delete
                        </SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface HoldingValue {
  quantity: number;
  avgCost: number;
  price: number | null;
}

async function loadHoldingValues(client: SupabaseClient): Promise<HoldingValue[]> {
  const { data } = await client.from('holdings').select('stock_id, quantity, avg_cost');
  const closes = await getLastCloses(client, (data ?? []).map((row) => row.stock_id));
  return (data ?? []).map((row) => ({ quantity: Number(row.quantity), avgCost: Number(row.avg_cost), price: closes.get(row.stock_id)?.close ?? null }));
}

// Before tracking starts there is no current value: use what the holdings cost.
function holdingsCost(holdings: HoldingValue[]): number {
  return holdings.reduce((sum, holding) => sum + holding.quantity * holding.avgCost, 0);
}

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const { message } = await searchParams;
  const { client } = await getCurrentUser();
  const { transactions, tbillRatePct, goal, inflationRatePct, real, result, journal } = await loadPerformance(client);
  const [holdingValues, otherAssets] = await Promise.all([loadHoldingValues(client), loadOtherAssets(client)]);
  // The goal counts everything you own: shares plus FDs, T-bills and savings from the Wealth page.
  const otherRs = summariseWealth(0, otherAssets, todaySLT(), null).otherValue;
  const sharesRs = result ? result.currentValue : holdingsCost(holdingValues);
  const startRs = sharesRs + otherRs;
  const oldestFirst = [...transactions].reverse();
  const profit = realizedSummary(oldestFirst);
  const taxYears = taxYearRows(realizedSummary(oldestFirst, taxYearOf));
  let startNote = result ? 'your portfolio today' : 'what your holdings cost';
  if (otherRs > 0) startNote += ' plus your FDs, T-bills and savings on the Wealth page';
  const goalRates = ratesFromPerformance(result, tbillRatePct, goal?.expectedPct ?? null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Performance</h1>
        <p className="mt-1 text-sm muted">
          Is picking stocks worth the risk? Your return compared with simply holding the whole market (ASPI) and with risk-free T-bills,
          over the same days. Measured the way funds do it, so adding money on a good or bad day does not skew the percentage.
        </p>
      </div>
      <FlashMessage message={message} />

      {!result && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Start tracking</h2>
          <p className="text-sm">
            Your current holdings are recorded as bought today at the latest prices. From then on, record every buy, sell and dividend here
            and the comparison builds up day by day.
          </p>
          <form action={startTracking}>
            <SubmitButton variant="primary" pendingLabel="Starting...">
              Start tracking from today
            </SubmitButton>
          </form>
          <p className="text-xs muted">
            No holdings yet? Add them on the{' '}
            <Link href="/portfolio" className="underline">
              Portfolio
            </Link>{' '}
            page first.
          </p>
        </section>
      )}

      {result && <Results result={result} />}
      {real && <RealCards real={real} />}

      <div className="grid gap-4 md:grid-cols-2">
        {result && <TradeForm />}
        <TbillForm rate={tbillRatePct} />
        <InflationForm rate={inflationRatePct} />
        {result && <ImportTradesForm />}
      </div>

      <ProfitSummary summary={profit} unrealized={unrealizedRs(holdingValues)} taxYears={taxYears} />

      <GoalSection goal={goal} startRs={startRs} startNote={startNote} rates={goalRates} />

      {result && <JournalSection entries={journal} />}
      {transactions.length > 0 && <History transactions={transactions} />}

      {result && (
        <details className="text-sm">
          <summary className="cursor-pointer muted">Start again</summary>
          <form action={restartTracking} className="mt-2 space-y-2">
            <p className="text-xs muted">Deletes the whole trade history (your holdings stay). Use it only if the history got messed up.</p>
            <SubmitButton pendingLabel="Clearing..." confirmMessage="Delete your whole trade history and journal? This cannot be undone.">
              Delete history and start again
            </SubmitButton>
          </form>
        </details>
      )}
    </div>
  );
}
