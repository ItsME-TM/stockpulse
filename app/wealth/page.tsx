// Wealth page (/wealth): shares plus FDs, T-bills, bonds and savings: net worth, target % in shares and maturities.
import FlashMessage from '@/components/FlashMessage';
import SubmitButton from '@/components/SubmitButton';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber } from '@/lib/db/queries';
import { loadWealth } from '@/lib/wealth/load';
import NumberPop from '@/components/NumberPop';
import { allocationSentence, ASSET_KINDS, kindLabel, maturitySentence } from '@/lib/wealth/wealth';
import { addAsset, removeAsset, saveAllocation } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Wealth' };

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

function Bar({ percent }: { percent: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
      <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500 transition-all duration-700" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

export default async function WealthPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const { message } = await searchParams;
  const { client } = await getCurrentUser();
  const wealth = await loadWealth(client);
  const allocation = allocationSentence(wealth);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Your whole wealth</h1>
        <p className="mt-1 text-sm muted">
          Shares plus the money you keep elsewhere: fixed deposits, T-bills, bonds, unit trusts, savings and cash. Fixed-income values
          include interest so far (simple, before tax).
        </p>
      </div>
      <FlashMessage message={message} />

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card">
          <div className="stat-label">Net worth</div>
          <div className="stat-value">
            <NumberPop value={rupees(wealth.netWorth)} />
          </div>
        </div>
        <div className="card">
          <div className="stat-label">In shares</div>
          <div className="stat-value">{formatNumber(wealth.equityPct, 0)}%</div>
          <p className="mt-1 text-xs muted">{rupees(wealth.sharesValue)} at the latest prices</p>
        </div>
        <div className="card">
          <div className="stat-label">Elsewhere</div>
          <div className="stat-value">{rupees(wealth.otherValue)}</div>
          <p className="mt-1 text-xs muted">{wealth.assets.length} holdings outside the stock market</p>
        </div>
      </div>

      {wealth.maturingSoon.length > 0 && (
        <section className="card space-y-1 !border-orange-500/40">
          <h2 className="font-semibold">Maturing soon</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {wealth.maturingSoon.map((asset) => (
              <li key={asset.id}>{maturitySentence(asset)}</li>
            ))}
          </ul>
          <p className="text-xs muted">The morning Telegram digest reminds you a week before.</p>
        </section>
      )}

      <section className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-3">
          <h2 className="font-semibold">Where your money is</h2>
          {wealth.groups.map((group) => (
            <div key={group.label}>
              <div className="flex justify-between text-sm">
                <span className="font-medium">{group.label}</span>
                <span className="muted">
                  {rupees(group.value)} · {formatNumber(group.sharePct, 1)}%
                </span>
              </div>
              <Bar percent={group.sharePct} />
            </div>
          ))}
        </div>
        <form action={saveAllocation} className="card space-y-2">
          <h2 className="font-semibold">Shares vs safer money</h2>
          <p className="text-sm muted">
            How much of your wealth do you want in shares? Shares grow more over time but can fall 30% or more in a bad year; FDs and
            T-bills don&apos;t. A common rule: keep in safer holdings what you may need in the next 3-5 years.
          </p>
          {allocation && <p className="text-sm font-medium">{allocation}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <input
              name="target_equity_pct"
              type="number"
              step="any"
              min="0"
              max="100"
              className="input w-32"
              placeholder="e.g. 60"
              defaultValue={wealth.targetEquityPct ?? ''}
              aria-label="Target % in shares"
            />
            <span className="text-sm muted">% in shares</span>
            <SubmitButton variant="primary" pendingLabel="Saving...">
              Save target
            </SubmitButton>
          </div>
        </form>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Holdings outside shares</h2>
        {wealth.assets.length === 0 ? (
          <p className="text-sm muted">Nothing added yet. Add your FDs, T-bills and savings below to see your whole picture.</p>
        ) : (
          <div className="table-scroll">
            <table className="w-full">
              <thead>
                <tr className="text-xs muted">
                  <th className="table-cell">Name</th>
                  <th className="table-cell">Kind</th>
                  <th className="table-cell text-right">Put in</th>
                  <th className="table-cell text-right">Rate</th>
                  <th className="table-cell text-right">Value now</th>
                  <th className="table-cell">Matures</th>
                  <th className="table-cell" />
                </tr>
              </thead>
              <tbody>
                {wealth.assets.map((asset) => (
                  <tr key={asset.id} className="row-hover">
                    <td className="table-cell font-medium">{asset.name}</td>
                    <td className="table-cell">{kindLabel(asset.kind)}</td>
                    <td className="table-cell text-right">{rupees(asset.amount)}</td>
                    <td className="table-cell text-right">{asset.ratePct === null ? '-' : `${formatNumber(asset.ratePct, 2)}%`}</td>
                    <td className="table-cell text-right">{rupees(asset.valueNow)}</td>
                    <td className="table-cell">{asset.maturityDate ?? '-'}</td>
                    <td className="table-cell">
                      <form action={removeAsset}>
                        <input type="hidden" name="id" value={asset.id} />
                        <SubmitButton pendingLabel="Removing..." confirmMessage={`Remove ${asset.name}?`}>
                          Remove
                        </SubmitButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <form action={addAsset} className="card grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <h2 className="font-semibold sm:col-span-2 lg:col-span-4">Add a holding</h2>
        <select name="kind" className="input" defaultValue="fd" aria-label="Kind">
          {ASSET_KINDS.map((item) => (
            <option key={item.kind} value={item.kind}>
              {item.label}
            </option>
          ))}
        </select>
        <input name="name" className="input" placeholder="Name (NSB 12-month FD)" required />
        <input name="amount" type="number" step="any" min="0" className="input" placeholder="Amount (Rs)" required />
        <input name="rate_pct" type="number" step="any" min="0" max="50" className="input" placeholder="Yearly rate % (FD, T-bill, bond)" />
        <label className="text-xs muted">
          Start date
          <input name="start_date" type="date" className="input mt-1" />
        </label>
        <label className="text-xs muted">
          Matures on
          <input name="maturity_date" type="date" className="input mt-1" />
        </label>
        <input name="notes" className="input" placeholder="Notes (optional)" />
        <div className="self-end">
          <SubmitButton variant="primary" pendingLabel="Adding...">
            Add
          </SubmitButton>
        </div>
        <p className="text-xs muted sm:col-span-2 lg:col-span-4">
          For FDs, T-bills and bonds enter what you put in, the rate and the dates: interest is added up to today. For unit trusts,
          savings and cash enter today&apos;s value and update it now and then.
        </p>
      </form>
    </div>
  );
}
