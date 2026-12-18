// Phone screenshot copy of the Portfolio page with made-up data (throwaway branch, never merged). Original: /portfolio: holdings with P&L, where your money is (by sector and vs targets), add/import holdings, watchlist and the dividend income plan.
import Link from 'next/link';
import FlashMessage from '@/components/FlashMessage';
import SubmitButton from '@/components/SubmitButton';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { addHolding, addWatch, importCsv, removeHolding, removeWatch } from '@/app/portfolio/actions';
import { ComingUpCard } from '@/components/ComingUpCard';
import { DividendIncomeCard } from '@/components/DividendIncomeCard';
import { AllocationChart } from '@/components/AllocationChart';
import { buildAllocation } from '@/lib/portfolio/allocation';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Portfolio' };

export default async function PortfolioPage({ searchParams }: { searchParams: Promise<{ error?: string; imported?: string; saved?: string }> }) {
  const { error, imported, saved } = await searchParams;
  // Made-up data for a phone screenshot: nothing here comes from the database.
  const SECTOR_PLAN: [string, number][] = [["Capital Goods", 3], ["Banks", 3], ["Diversified Financials", 3], ["Food, Beverage & Tobacco", 1], ["Insurance", 1], ["Real Estate Management & Development", 1], ["Energy", 1], ["Materials", 1], ["Utilities", 1], ["Telecommunication Services", 1], ["Retailing", 1], ["Consumer Services", 1], ["Transportation", 1], ["Health Care", 1], ["Media", 3]];
  const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let n = 0;
  const holdings: any[] = [];
  for (const [sector, count] of SECTOR_PLAN) {
    for (let i = 0; i < count; i++) {
      const symbol = `${LETTERS[n % 23]}${LETTERS[(n * 7) % 23]}${LETTERS[(n * 5 + 3) % 23]}${n % 3 === 0 ? 'L' : ''}.N0000`;
      holdings.push({ id: n + 1, stock_id: n + 1, quantity: 50 + n * 37, avg_cost: 10 + n * 3.1, bought_on: null, target_pct: null, stocks: { symbol, name: symbol, sector } });
      n++;
    }
  }
  const watchlist: any[] = holdings.slice(0, 4).map((h) => ({ stock_id: h.stock_id, stocks: h.stocks }));
  const calendar: any = {
    yearlyDividendIncome: 18450,
    upcoming: holdings.slice(0, 5).map((h, i) => ({ date: `2026-12-${20 + i}`, symbol: h.stocks.symbol, text: `${h.stocks.symbol}: XD for a Rs ${(0.5 + i).toFixed(2)} interim dividend (about Rs ${1200 + i * 300} for your shares)`, incomeRs: 1200, announcementId: i + 1, url: null })),
  };
  const incomePlan: any = {
    months: Array.from({ length: 12 }, (_, i) => ({ month: `2027-${String(i + 1).padStart(2, '0')}`, announcedRs: i === 0 ? 2400 : 0, expectedRs: [0, 800, 3200, 0, 1500, 4100, 0, 900, 2600, 0, 1200, 3000][i] })),
    nextYearRs: 19700, nextYearAfterTaxRs: 16745, xdDrop: { cases: 0, averageDropShare: null },
    stocks: holdings.slice(0, 6).map((h, i) => ({ stockId: h.stock_id, symbol: h.stocks.symbol, lastYearPerShare: 1.5 + i, yieldOnCostPct: 4.2 + i, currentYieldPct: 3.8 + i, yearsPaid: 3, yearsChecked: 3, steadiness: 'every year' })),
  };
  const received = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, amountRs: [0, 700, 2900, 0, 1300, 3800, 0, 800, 2400, 0, 1100, 2700][i] }));
  const closes = new Map<number, { close: number }>(holdings.map((h) => [h.stock_id, { close: h.avg_cost * (0.8 + (h.stock_id % 5) * 0.1) }]));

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
