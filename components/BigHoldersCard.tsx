// Card: the company's biggest shareholders from its latest quarterly report, how concentrated ownership is, and
// which of them you follow on the Whales tab. Facts from the filing only.
import Link from 'next/link';
import { formatNumber } from '@/lib/db/queries';
import { OwnershipSummary } from '@/lib/whales/concentration';
import { StockOwnership } from '@/lib/whales/load';

const SHOWN_HOLDERS = 10;

function pctText(pct: number | null): string {
  return pct === null ? '-' : `${formatNumber(pct, 2)}%`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="stat-label">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function HolderRows({ ownership, followedKeys }: { ownership: StockOwnership; followedKeys: Map<string, string> }) {
  return (
    <>
      {ownership.holders.map((holder) => {
        const followedAs = followedKeys.get(holder.holder_key);
        return (
          <tr key={holder.rank} className="row-hover">
            <td className="table-cell">
              {holder.rank}. {holder.holder_name}
              {followedAs && <span className="ml-2 rounded-full tone-up px-2 py-0.5 text-xs">You follow: {followedAs}</span>}
            </td>
            <td className="table-cell text-right">{formatNumber(holder.shares, 0)}</td>
            <td className="table-cell text-right">{pctText(holder.pct)}</td>
          </tr>
        );
      })}
    </>
  );
}

// followedKeys: holder_key -> the whale's name, for holders that match someone on your Whales list.
// groupLine: "Part of the ... group" when a listed company holds 20%+ of this one (or this one is the top of a group).
export function BigHoldersCard({
  ownership,
  summary,
  followedKeys,
  groupLine = null,
}: {
  ownership: StockOwnership | null;
  summary: OwnershipSummary | null;
  followedKeys: Map<string, string>;
  groupLine?: string | null;
}) {
  if (!ownership || !summary) {
    return (
      <section className="card space-y-1">
        <h2 className="font-semibold">Big holders</h2>
        <p className="text-sm muted">No top-20 shareholder list on file yet. It is read from the quarterly report by the shareholders job.</p>
      </section>
    );
  }

  const shown: StockOwnership = { ...ownership, holders: ownership.holders.slice(0, SHOWN_HOLDERS) };
  const rest: StockOwnership = { ...ownership, holders: ownership.holders.slice(SHOWN_HOLDERS) };
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Big holders</h2>
        <span className="text-xs muted">Top-20 list as at {ownership.asOf}</span>
      </div>
      <div className="flex flex-wrap gap-6">
        <Stat label="Largest holder" value={pctText(summary.largestPct)} />
        <Stat label="Top 20 together" value={pctText(summary.top20Pct)} />
        <Stat label="Public holding (report)" value={pctText(summary.publicHoldingPct)} />
      </div>
      {groupLine && <p className="text-sm">{groupLine}</p>}
      {summary.warning && <p className="rounded-xl tone-warn px-3 py-2 text-sm">{summary.warning}</p>}
      <div className="table-scroll">
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Holder</th>
              <th className="table-cell text-right">Shares</th>
              <th className="table-cell text-right">%</th>
            </tr>
          </thead>
          <tbody>
            <HolderRows ownership={shown} followedKeys={followedKeys} />
          </tbody>
        </table>
      </div>
      {rest.holders.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm muted">Show the other {rest.holders.length}</summary>
          <div className="table-scroll mt-2">
            <table className="w-full">
              <tbody>
                <HolderRows ownership={rest} followedKeys={followedKeys} />
              </tbody>
            </table>
          </div>
        </details>
      )}
      <p className="text-xs muted">
        From the company&apos;s quarterly report (published 45-60 days after the quarter). &quot;Bank PLC/Name&quot; is a margin account
        held for that person. Follow investors on the{' '}
        <Link href="/whales" className="underline">
          Whales
        </Link>{' '}
        tab.
      </p>
    </section>
  );
}
