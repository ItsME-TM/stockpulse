// Performance page section: decision journal, how each trade worked out vs the ASPI.
import Link from 'next/link';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { SIGNAL_LABELS } from '@/lib/notify/explain';
import { JournalEntry } from '@/lib/performance/journal';

function changeClass(value: number | null): string {
  if (value === null || value === 0) return '';
  return value > 0 ? 'text-up' : 'text-down';
}

function Horizon({ label, stockPct, aspiPct }: { label: string; stockPct: number | null; aspiPct: number | null }) {
  if (stockPct === null) return <span className="muted">{label}: not yet</span>;
  return (
    <span>
      {label}: <span className={changeClass(stockPct)}>{formatPercent(stockPct)}</span>
      <span className="muted"> (ASPI {formatPercent(aspiPct)})</span>
    </span>
  );
}

// Every buy and sell with your reason, the AI signal that day and what happened next.
export function JournalSection({ entries }: { entries: JournalEntry[] }) {
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Decision journal</h2>
        <p className="text-sm muted">
          Your reasons next to what really happened after 1, 3 and 6 months (and the ASPI over the same time). Over a year this shows
          which of your reasons make money, and whether following or ignoring the AI signal worked for you.
        </p>
      </div>
      {entries.length === 0 && <p className="text-sm muted">Record a buy or sell with a reason and it shows up here.</p>}
      <ul className="space-y-3">
        {entries.map((entry) => {
          const { trade } = entry;
          return (
            <li key={trade.id} className="border-t pt-3 text-sm" style={{ borderColor: 'var(--line)' }}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <span className="font-semibold">{trade.kind === 'buy' ? 'Bought' : 'Sold'}</span>{' '}
                  <Link href={`/stocks/${encodeURIComponent(trade.symbol)}`} className="font-semibold hover:underline">
                    {trade.symbol}
                  </Link>{' '}
                  at Rs {formatNumber(trade.price)} on {trade.tradeDate}
                </span>
                <span className="text-xs muted">AI signal then: {entry.signalThen ? (SIGNAL_LABELS[entry.signalThen] ?? entry.signalThen) : 'none'}</span>
              </div>
              <p className="mt-1">{trade.notes ? `Why: ${trade.notes}` : <span className="muted">No reason written down.</span>}</p>
              {(trade.targetPrice !== null || trade.stopPrice !== null) && (
                <p className="text-xs muted">
                  {trade.targetPrice !== null && `Target Rs ${formatNumber(trade.targetPrice)}${entry.targetHit ? ' (reached)' : ''}`}
                  {trade.targetPrice !== null && trade.stopPrice !== null && ' · '}
                  {trade.stopPrice !== null && `Wrong below Rs ${formatNumber(trade.stopPrice)}${entry.stopHit ? ' (hit)' : ''}`}
                </p>
              )}
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {entry.horizons.map((horizon) => (
                  <Horizon key={horizon.label} {...horizon} />
                ))}
                <span>
                  Now: <span className={changeClass(entry.nowPct)}>{formatPercent(entry.nowPct)}</span>
                </span>
              </div>
              <p className="mt-1 text-xs font-medium">{entry.verdict}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
