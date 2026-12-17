// Whales page (/whales): big investors you follow, where the public top-20 shareholder lists show them, and their moves.
// Facts from filings only: who held how many shares on which date. The page never labels anyone.
import Link from 'next/link';
import FlashMessage from '@/components/FlashMessage';
import SubmitButton from '@/components/SubmitButton';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { changeText } from '@/lib/whales/holdings';
import { countSnapshotLists, FeedItem, FeedKind, loadWhaleFeed, loadWhaleHoldings, loadWhales, WhaleWithHoldings } from '@/lib/whales/load';
import { MoveKind } from '@/lib/whales/moves';
import { loadStudies } from '@/lib/evidence/load';
import { evidenceSentence, EventKind, HORIZONS, KIND_LABELS, StudyRow, studyVerdict } from '@/lib/evidence/studies';
import { addWhale, deleteWhale, updateWhale } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Whales' };

const FEED_LABELS: Record<FeedKind, string> = {
  top20: 'Top-20 list',
  dealing: 'Director dealing',
  disclosure: 'Announcement',
};

// Direction only (more / fewer shares), in the app's up/down colours.
const MOVE_TONES: Record<MoveKind, string> = {
  new: 'tone-up',
  increased: 'tone-up',
  cut: 'tone-down',
  left: 'tone-down',
};

function stockHref(symbol: string): string {
  return `/stocks/${encodeURIComponent(symbol)}`;
}

function pctText(pct: number | null): string {
  return pct === null ? '-' : `${formatNumber(pct, 2)}%`;
}

function changeTone(shares: number, sharesBefore: number | null): string {
  if (sharesBefore === null || shares === sharesBefore) return '';
  return shares > sharesBefore ? 'text-up' : 'text-down';
}

function WhaleForm({ whale }: { whale?: WhaleWithHoldings }) {
  const action = whale ? updateWhale : addWhale;
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2">
      {whale && <input type="hidden" name="id" value={whale.id} />}
      <input name="name" className="input" placeholder="Name (Dhammika Perera)" defaultValue={whale?.name ?? ''} required />
      <input name="notes" className="input" placeholder="Notes (optional)" defaultValue={whale?.notes ?? ''} />
      <textarea
        name="aliases"
        rows={3}
        className="input sm:col-span-2"
        placeholder={'Other ways filings write the name, one per line:\nW.D.D. Perera\nVallibel One PLC'}
        defaultValue={whale?.aliases.join('\n') ?? ''}
        aria-label="Name variants"
      />
      <div className="sm:col-span-2">
        <SubmitButton variant="primary" pendingLabel="Saving...">
          {whale ? 'Save changes' : 'Follow'}
        </SubmitButton>
      </div>
    </form>
  );
}

function HoldingsTable({ whale }: { whale: WhaleWithHoldings }) {
  if (whale.holdings.length === 0) {
    return <p className="text-sm muted">Not found in any top-20 list on file yet. Check the name variants: filings often use initials (W.D.D. Perera) or a company name.</p>;
  }
  return (
    <div className="table-scroll">
      <table className="w-full">
        <thead>
          <tr className="text-xs muted">
            <th className="table-cell">Stock</th>
            <th className="table-cell text-right">% of company</th>
            <th className="table-cell text-right">Shares</th>
            <th className="table-cell text-right">
              <span className="sm:hidden">Change</span>
              <span className="hidden sm:inline">Change vs list before</span>
            </th>
            <th className="table-cell text-right">Value now</th>
            <th className="table-cell">List date</th>
          </tr>
        </thead>
        <tbody>
          {whale.holdings.map((holding) => (
            <tr key={holding.stockId} className="row-hover" style={holding.inLatestList ? undefined : { opacity: 0.6 }}>
              <td className="table-cell font-medium">
                <Link href={stockHref(holding.symbol)} className="underline">
                  {holding.symbol}
                </Link>
                <div className="text-xs muted" title={holding.names.join(' / ')}>
                  {holding.names.length > 1 ? `${holding.names.length} accounts` : holding.names[0]}
                </div>
              </td>
              <td className="table-cell text-right">{pctText(holding.pct)}</td>
              <td className="table-cell text-right">{formatNumber(holding.shares, 0)}</td>
              <td className={`table-cell text-right ${changeTone(holding.shares, holding.sharesBefore)}`}>{changeText(holding) || '-'}</td>
              <td className="table-cell text-right">{holding.valueRs === null ? '-' : formatRupeesShort(holding.valueRs)}</td>
              <td className="table-cell">
                {holding.asOf}
                {!holding.inLatestList && <div className="text-xs muted">not in the {holding.latestListDate} top 20</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WhaleCard({ whale }: { whale: WhaleWithHoldings }) {
  const current = whale.holdings.filter((holding) => holding.inLatestList);
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{whale.name}</h2>
          {whale.aliases.length > 0 && <p className="text-xs muted">Also matched as: {whale.aliases.join(', ')}</p>}
          {whale.notes && <p className="mt-1 text-sm muted">{whale.notes}</p>}
        </div>
        <div className="flex gap-6">
          <div>
            <div className="stat-label">Stocks (latest lists)</div>
            <div className="stat-value">{current.length}</div>
          </div>
          <div>
            <div className="stat-label">Value at today&apos;s prices</div>
            <div className="stat-value">{formatRupeesShort(whale.totalValueRs)}</div>
          </div>
        </div>
      </div>
      <HoldingsTable whale={whale} />
      <details>
        <summary className="cursor-pointer text-sm muted">Edit name variants or stop following</summary>
        <div className="mt-3 space-y-3">
          <WhaleForm whale={whale} />
          <form action={deleteWhale}>
            <input type="hidden" name="id" value={whale.id} />
            <SubmitButton pendingLabel="Removing..." confirmMessage={`Stop following ${whale.name}?`}>
              Stop following
            </SubmitButton>
          </form>
        </div>
      </details>
    </section>
  );
}

const EVIDENCE_KINDS: EventKind[] = ['whale_buy', 'holder_raise'];
const LONGER_HORIZON_DAYS = HORIZONS[HORIZONS.length - 1].days;

// "What happened next" after the top-20 changes, from the weekly evidence job: following a name is judged on results.
function EvidenceCard({ studies }: { studies: StudyRow[] }) {
  return (
    <section className="card space-y-2">
      <h2 className="font-semibold">Did following them pay off?</h2>
      <ul className="space-y-1 text-sm">
        {EVIDENCE_KINDS.map((kind) => {
          const row = studies.find((study) => study.kind === kind && study.horizonDays === LONGER_HORIZON_DAYS);
          const sentence = row ? evidenceSentence(row) : null;
          return (
            <li key={kind}>
              <span className="font-medium">{KIND_LABELS[kind]}:</span> {sentence ?? (row ? studyVerdict(row) : 'Not measured yet')}
              {sentence && row && <span className="muted"> ({studyVerdict(row)})</span>}
            </li>
          );
        })}
      </ul>
      <p className="text-xs muted">
        Measured from the day each report came out (no hindsight), against the ASPI. Updated every Saturday by the evidence job; past
        results do not promise future ones.
      </p>
    </section>
  );
}

function FeedList({ items }: { items: FeedItem[] }) {
  if (items.length === 0) return <p className="text-sm muted">No moves on file yet for the investors you follow.</p>;
  return (
    // Phone: date and label on one line, the sentence full width under them. From sm up: one row, as before
    // (sm:contents drops the wrapper so date, label and sentence sit side by side).
    <ul className="space-y-3 sm:space-y-2">
      {items.map((item, index) => (
        <li
          key={`${item.kind}-${item.stockId}-${item.date}-${index}`}
          className="flex flex-col gap-1 text-sm sm:flex-row sm:items-start sm:gap-x-3"
        >
          <span className="flex items-center gap-2 sm:contents">
            <span className="shrink-0 muted sm:w-24">{item.date}</span>
            <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${item.move ? MOVE_TONES[item.move] : 'tone-neutral'}`}>
              {FEED_LABELS[item.kind]}
            </span>
          </span>
          <span className="min-w-0 break-words sm:flex-1">
            <span className="font-medium">{item.whaleName}</span>
            {' · '}
            <Link href={stockHref(item.symbol)} className="underline">
              {item.symbol}
            </Link>
            {': '}
            {item.text}
            {item.url && (
              <>
                {' '}
                <a href={item.url} target="_blank" rel="noreferrer" className="underline muted">
                  filing
                </a>
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function WhalesPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const { message } = await searchParams;
  const { client } = await getCurrentUser();
  const whales = await loadWhales(client);
  const [withHoldings, feed, listsOnFile, studies] = await Promise.all([
    loadWhaleHoldings(client, whales),
    loadWhaleFeed(client, whales),
    countSnapshotLists(client),
    loadStudies(client),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Whales</h1>
        <p className="mt-1 text-sm muted">
          Follow big investors through public filings: the twenty largest shareholders printed in each quarterly report, director
          dealings and 5% stake announcements. These are facts from the filings (who held how many shares on which date), not
          opinions about anyone. Whether following a name pays off is judged on results (see &quot;Did following them pay off?&quot; below).
        </p>
      </div>
      <FlashMessage message={message} />

      {listsOnFile === 0 && (
        <div className="card tone-warn border-transparent text-sm">
          No shareholder lists on file yet. Run <strong>Admin → Top-20 shareholders (Whales)</strong> once (it reads the quarterly report PDFs);
          after that it runs every evening.
        </div>
      )}

      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">What these lists can and cannot show</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 muted">
          <li>Lists come out with the quarterly report, 45-60 days after the quarter ends. A move shown today may be months old.</li>
          <li>Only the top 20 holders are printed. &quot;No longer in the top 20&quot; does not mean they sold everything.</li>
          <li>Margin and custody accounts are written as &quot;Bank PLC/Owner&quot;; the owner&apos;s name is what gets matched.</li>
          <li>Holdings through nominees or companies only show up if you add those company names as variants.</li>
          <li>CSE does not publish who is behind each trade, so day-to-day buying and selling by a person cannot be seen.</li>
        </ul>
      </details>

      {withHoldings.map((whale) => (
        <WhaleCard key={whale.id} whale={whale} />
      ))}

      {whales.length > 0 && (
        <section className="card">
          <h2 className="mb-3 font-semibold">Latest moves</h2>
          <FeedList items={feed} />
        </section>
      )}

      <EvidenceCard studies={studies} />

      <section className="card space-y-2">
        <h2 className="font-semibold">Follow an investor</h2>
        <p className="text-sm muted">
          Add every way the filings write the name: with initials, with and without &quot;Mr.&quot;, and the companies they hold through.
          Single common surnames are ignored, so a name like &quot;Perera&quot; alone will not match.
        </p>
        <WhaleForm />
      </section>
    </div>
  );
}
