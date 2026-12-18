// Portfolio page (/portfolio): holdings with P&L, where your money is (by sector and vs targets), add/import holdings, watchlist and the dividend income plan.
import Link from 'next/link';
import FlashMessage from '@/components/FlashMessage';
import SubmitButton from '@/components/SubmitButton';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent, getLastCloses } from '@/lib/db/queries';
import { addHolding, addWatch, importCsv, removeHolding, removeWatch } from './actions';
import { loadCalendar } from '@/lib/events/load';
import { ComingUpCard } from '@/components/ComingUpCard';
import { DividendIncomeCard } from '@/components/DividendIncomeCard';
import { loadIncomePlan } from '@/lib/events/income-load';
import { AllocationChart } from '@/components/AllocationChart';
import { buildAllocation } from '@/lib/portfolio/allocation';
import { receivedByMonth, receivedSince } from '@/lib/events/received';
import { todaySLT } from '@/lib/dates';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Portfolio' };

export default async function PortfolioPage({ searchParams }: { searchParams: Promise<{ error?: string; imported?: string; saved?: string }> }) {
  const { error, imported, saved } = await searchParams;
  const { client } = await getCurrentUser();

  const [{ data: holdings }, { data: watchlist }, calendar, incomePlan, { data: dividendRows }] = await Promise.all([
    client.from('holdings').select('id, stock_id, quantity, avg_cost, bought_on, target_pct, stocks(symbol, name, sector)'),
    client.from('watchlist').select('stock_id, stocks(symbol, name)'),
    loadCalendar(client),
    loadIncomePlan(client),
    client.from('transactions').select('trade_date, amount').eq('kind', 'dividend').gte('trade_date', receivedSince(todaySLT())),
  ]);
  const received = receivedByMonth((dividendRows ?? []).map((row) => ({ trade_date: row.trade_date, amount: row.amount === null ? null : Number(row.amount) })), todaySLT());
  const closes = await getLastCloses(client, (holdings ?? []).map((holding) => holding.stock_id));

  let totalValue = 0;
  let totalCost = 0;
  const rows = (holdings ?? []).map((holding: any) => {
    const stock = Array.isArray(holding.stocks) ? holding.stocks[0] : holding.stocks;
    const close = closes.get(holding.stock_id)?.close ?? null;
    const cost = Number(holding.avg_cost) * Number(holding.quantity);
    const value = close !== null ? close * Number(holding.quantity) : null;
    if (value !== null) {
      totalValue += value;
      totalCost += cost;
    }
    return { holding, stock, close, value, pnlPercent: value !== null ? ((value - cost) / cost) * 100 : null };
  });
  const allocation = buildAllocation(
    rows.map(({ holding, stock, value }) => ({
      symbol: stock?.symbol ?? '?',
      sector: stock?.sector ?? null,
      value: value ?? 0,
      targetPct: holding.target_pct === null || holding.target_pct === undefined ? null : Number(holding.target_pct),
    })),
  );

  return (
    <div className="space-y-6">
      <h1 className="page-title">Portfolio</h1>
      <FlashMessage message={error} tone="problem" />
      <FlashMessage message={imported ? `Imported ${imported} holdings.` : saved} tone="success" />

      <section className="card">
        <div className="mb-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold">Holdings</span>
          <span className="muted">
            Value LKR {formatNumber(totalValue, 0)} · P&amp;L {formatPercent(totalCost ? ((totalValue - totalCost) / totalCost) * 100 : null)}
          </span>
        </div>
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Stock</th>
                <th className="table-cell">Qty</th>
                <th className="table-cell">Avg cost</th>
                <th className="table-cell">Last</th>
                <th className="table-cell">Value</th>
                <th className="table-cell">P&amp;L</th>
                <th className="table-cell" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ holding, stock, close, value, pnlPercent }) => (
                <tr key={holding.id} className="row-hover">
                  <td className="table-cell">
                    <Link className="underline" href={`/stocks/${encodeURIComponent(stock?.symbol ?? '')}`}>
                      {stock?.symbol}
                    </Link>
                  </td>
                  <td className="table-cell">{formatNumber(holding.quantity, 0)}</td>
                  <td className="table-cell">{formatNumber(holding.avg_cost)}</td>
                  <td className="table-cell">{formatNumber(close)}</td>
                  <td className="table-cell">{formatNumber(value, 0)}</td>
                  <td className={`table-cell ${(pnlPercent ?? 0) >= 0 ? 'text-up' : 'text-down'}`}>{formatPercent(pnlPercent)}</td>
                  <td className="table-cell">
                    {/* One row: inside the table a wrapping row stacked the three buttons and made every holding three rows tall on a phone. */}
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <Link className="btn" href={`/stocks/${encodeURIComponent(stock?.symbol ?? '')}?trade=buy#trade`}>
                        Buy
                      </Link>
                      <Link className="btn" href={`/stocks/${encodeURIComponent(stock?.symbol ?? '')}?trade=sell#trade`}>
                        Sell
                      </Link>
                      <form action={removeHolding}>
                        <input type="hidden" name="id" value={holding.id} />
                        <SubmitButton pendingLabel="Removing..." confirmMessage={`Remove ${stock?.symbol} from your holdings? (To record a sale, use Sell instead.)`}>
                          Remove
                        </SubmitButton>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="text-sm muted">No holdings yet.</p>}
      </section>

      <AllocationChart allocation={allocation} />

      <ComingUpCard calendar={calendar} />
      {(holdings ?? []).length > 0 && <DividendIncomeCard plan={incomePlan} received={received} />}

      <section className="grid gap-4 md:grid-cols-2">
        <form action={addHolding} className="card space-y-2">
          <h2 className="font-semibold">Add or update a holding</h2>
          <p className="text-xs muted">
            Tracking your return? Record buys and sells on the{' '}
            <Link href="/performance" className="underline">
              Performance
            </Link>{' '}
            page instead: it updates the holding and keeps your return correct.
          </p>
          <input className="input" name="symbol" placeholder="Symbol (JKH or JKH.N0000)" required />
          <div className="grid grid-cols-2 gap-2">
            <input className="input" name="quantity" type="number" step="any" placeholder="Quantity" required />
            <input className="input" name="avg_cost" type="number" step="any" placeholder="Average cost" required />
          </div>
          <input className="input" name="bought_on" type="date" />
          <input className="input" name="notes" placeholder="Notes (optional)" />
          <SubmitButton variant="primary" pendingLabel="Saving...">
            Save holding
          </SubmitButton>
        </form>

        <form action={importCsv} className="card space-y-2">
          <h2 className="font-semibold">Import CSV (from ATrad)</h2>
          <p className="text-xs muted">Needs columns for symbol, quantity and average cost. Existing holdings with the same symbol are updated.</p>
          <input className="input" name="file" type="file" accept=".csv,text/csv" />
          <textarea className="input" name="csv_text" rows={4} placeholder="...or paste CSV text here" />
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton variant="primary" pendingLabel="Importing...">
              Import
            </SubmitButton>
            <a href="/api/export?kind=holdings" className="btn" download>
              Download my holdings (CSV)
            </a>
          </div>
        </form>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Watchlist</h2>
        <div className="mb-3 flex flex-wrap gap-2">
          {(watchlist ?? []).map((entry: any) => {
            const stock = Array.isArray(entry.stocks) ? entry.stocks[0] : entry.stocks;
            return (
              <form key={entry.stock_id} action={removeWatch} className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm" style={{ background: 'var(--card-raised)' }}>
                <Link href={`/stocks/${encodeURIComponent(stock?.symbol ?? '')}`}>{stock?.symbol}</Link>
                <input type="hidden" name="stock_id" value={entry.stock_id} />
                <SubmitButton ariaLabel={`Remove ${stock?.symbol}`} className="!border-0 !px-1 !py-0 muted">
                  ×
                </SubmitButton>
              </form>
            );
          })}
          {(watchlist ?? []).length === 0 && <span className="text-sm muted">Nothing watched yet.</span>}
        </div>
        <form action={addWatch} className="flex gap-2">
          <input className="input" name="symbol" placeholder="Symbol to watch" required />
          <SubmitButton variant="primary" pendingLabel="Adding...">
            Add
          </SubmitButton>
        </form>
      </section>
    </div>
  );
}
