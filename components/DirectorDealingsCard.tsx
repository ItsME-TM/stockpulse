// Card: recent share buys and sells by company directors, with a buying / selling lean.
import Link from 'next/link';
import { formatRupeesShort } from '@/lib/db/queries';
import { DEALINGS_NOTE, dealingSentence, DirectorDealingRow, StockDealingSummary, summarySentence } from '@/lib/directors/dealings';

const MAX_ITEMS = 10;

function LeanBadge({ summary }: { summary: StockDealingSummary }) {
  if (summary.lean === 'buying') return <span className="rounded-full tone-up px-2 py-0.5 text-xs font-semibold">Directors buying</span>;
  if (summary.lean === 'selling') return <span className="rounded-full tone-down px-2 py-0.5 text-xs font-semibold">Directors selling</span>;
  return <span className="rounded-full tone-neutral px-2 py-0.5 text-xs font-semibold">Mixed</span>;
}

function NoticeLink({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <>
      {' '}
      <a href={url} target="_blank" rel="noreferrer" className="text-xs underline muted">
        notice
      </a>
    </>
  );
}

// One stock: the summary plus each reported dealing.
export function DirectorDealingsCard({ dealings, summary, days }: { dealings: DirectorDealingRow[]; summary: StockDealingSummary | null; days: number }) {
  return (
    <section className="card space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Director dealings (last {days} days)</h2>
        {summary && <LeanBadge summary={summary} />}
      </div>
      {dealings.length === 0 && <p className="text-sm muted">No director trades reported.</p>}
      {summary && <p className="text-sm">{summarySentence(summary)}</p>}
      <ul className="space-y-1.5 text-sm">
        {dealings.slice(0, MAX_ITEMS).map((row) => (
          <li key={row.announcementId}>
            {dealingSentence(row)}
            <NoticeLink url={row.url} />
          </li>
        ))}
      </ul>
      <p className="text-xs muted">{DEALINGS_NOTE}</p>
    </section>
  );
}

// Whole market: stocks where directors bought or sold the most, net.
export function MarketDealingsCard({ summaries, days, trackedIds }: { summaries: StockDealingSummary[]; days: number; trackedIds: Set<number> }) {
  return (
    <section className="card space-y-2">
      <h2 className="font-semibold">Director dealings (last {days} days)</h2>
      {summaries.length === 0 && <p className="text-sm muted">No director trades over Rs 1 mn reported. The events job reads them from CSE every morning.</p>}
      <ul className="space-y-1.5 text-sm">
        {summaries.slice(0, MAX_ITEMS * 2).map((summary) => (
          <li key={summary.stockId} className="flex flex-wrap items-center gap-2">
            <LeanBadge summary={summary} />
            <Link href={`/stocks/${encodeURIComponent(summary.symbol)}`} className="font-medium underline">
              {summary.symbol}
            </Link>
            {trackedIds.has(summary.stockId) && <span className="text-xs muted">(yours)</span>}
            <span className="muted">
              net {formatRupeesShort(summary.netValue)} · last {summary.lastDate ?? '-'}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs muted">{DEALINGS_NOTE}</p>
    </section>
  );
}
