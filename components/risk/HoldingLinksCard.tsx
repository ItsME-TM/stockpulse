// Risk page card: pairs of your holdings tied by group, board, owners or prices that move together. Diversification is
// smaller than the number of stocks suggests when several of them are really one bet.
import Link from 'next/link';
import { formatNumber } from '@/lib/db/queries';
import { HoldingLink } from '@/lib/connections/connections';

const PAIRS_SHOWN = 10;

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

export function HoldingLinksCard({ pairs, holdingCount }: { pairs: HoldingLink[]; holdingCount: number }) {
  if (holdingCount < 2) return null;
  return (
    <section id="links" className="card space-y-3">
      <div>
        <h2 className="font-semibold">Hidden links between your holdings</h2>
        <p className="text-sm muted">
          Holdings in the same group, with the same names on their boards, the same big owner, or prices that moved closely together. Bad news at one
          often reaches the other, so together they count as one bigger bet.
        </p>
      </div>
      {pairs.length === 0 ? (
        <p className="text-sm">No links found between your holdings in the filings and prices on file.</p>
      ) : (
        <ul className="space-y-3">
          {pairs.slice(0, PAIRS_SHOWN).map((pair) => (
            <li key={`${pair.first}-${pair.second}`} className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold">
                  <Link href={`/stocks/${encodeURIComponent(pair.first)}`} className="underline">
                    {shortSymbol(pair.first)}
                  </Link>{' '}
                  +{' '}
                  <Link href={`/stocks/${encodeURIComponent(pair.second)}`} className="underline">
                    {shortSymbol(pair.second)}
                  </Link>
                </span>
                <span className="muted">{formatNumber(pair.combinedWeightPct, 0)}% of your portfolio together</span>
              </div>
              <ul className="list-disc space-y-0.5 pl-5 text-xs muted">
                {pair.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
