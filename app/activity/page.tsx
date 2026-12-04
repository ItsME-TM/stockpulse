// Unusual activity page (/activity): volume spikes, steady buying, large trades, breakouts and big-holder disclosures, with pump-and-dump risk.
import Link from 'next/link';
import { getCurrentUser } from '@/lib/db/session';
import { formatPercent } from '@/lib/db/queries';
import { addDays, todaySLT } from '@/lib/dates';
import { loadDealings } from '@/lib/directors/load';
import { isMeaningful, summariseByStock } from '@/lib/directors/dealings';
import { MarketDealingsCard } from '@/components/DirectorDealingsCard';
import { loadWhaleFootprints } from '@/lib/whales/footprints-load';
import { Footprint, FOOTPRINT_NOTE } from '@/lib/whales/footprints';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Unusual activity' };

const LOOKBACK_DAYS = 7;
const MAX_ROWS = 300;
const DEALINGS_DAYS = 30;

const TYPE_LABELS: Record<string, string> = {
  volume_spike: 'Volume spike',
  accumulation: 'Steady buying',
  large_trades: 'Large trades',
  breakout: 'Price breakout',
};

const SCOPES = [
  { key: 'mine', label: 'My stocks' },
  { key: 'all', label: 'Whole market' },
];
const KINDS = [
  { key: 'all', label: 'Everything' },
  { key: 'disclosure', label: 'Official disclosures' },
  { key: 'price', label: 'Price & volume' },
];

const RISK_STYLES: Record<string, string> = {
  high: 'tone-down',
  medium: 'tone-warn',
  low: 'tone-up',
};

interface ActivityRow {
  stock_id: number;
  trade_date: string;
  signal_type: string;
  severity: string;
  risk_level: string | null;
  details: any;
  stocks: { symbol: string; name: string; sector: string | null } | { symbol: string; name: string; sector: string | null }[] | null;
}

// Never breaks the page: footprints need the Whales and Connections data, which may still be filling in.
async function loadFootprintsSafely(client: Parameters<typeof loadWhaleFootprints>[0]): Promise<Footprint[]> {
  try {
    return await loadWhaleFootprints(client);
  } catch (error) {
    console.error('activity whale footprints', error);
    return [];
  }
}

function FootprintsCard({ footprints }: { footprints: Footprint[] }) {
  if (footprints.length === 0) return null;
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">🐾 Whale footprints</h2>
        <p className="mt-1 text-xs muted">
          Unusual trading on the latest scan day in stocks the investors you follow hold, or in companies tied to theirs (same group, shared
          directors, shared big owner). {FOOTPRINT_NOTE}
        </p>
      </div>
      <ul className="space-y-2 text-sm">
        {footprints.map((footprint) => (
          <li key={footprint.stockId}>
            <Link href={`/stocks/${encodeURIComponent(footprint.symbol)}`} className="font-semibold">
              {footprint.symbol.split('.')[0]}
            </Link>
            <span className="ml-2 text-xs muted">{footprint.labels.join(' + ')}</span>
            {footprint.noNews && <span className="ml-2 rounded px-2 py-0.5 text-xs font-medium tone-warn">no news explains it</span>}
            <p className="text-xs muted">{footprint.ties.join(' · ')}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function filterLink(scope: string, kind: string) {
  return `/activity?scope=${scope}&kind=${kind}`;
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ scope?: string; kind?: string }> }) {
  const params = await searchParams;
  const scope = params.scope === 'all' ? 'all' : 'mine';
  const kind = KINDS.some((option) => option.key === params.kind) ? (params.kind as string) : 'all';
  const { client } = await getCurrentUser();

  const [{ data: signals }, { data: holdings }, { data: watchlist }, dealings, footprints] = await Promise.all([
    client
      .from('activity_signals')
      .select('stock_id, trade_date, signal_type, severity, risk_level, details, stocks(symbol, name, sector)')
      .gte('trade_date', addDays(todaySLT(), -LOOKBACK_DAYS))
      .order('trade_date', { ascending: false })
      .order('severity', { ascending: true }) // 'high' sorts before 'medium'
      .limit(MAX_ROWS),
    client.from('holdings').select('stock_id'),
    client.from('watchlist').select('stock_id'),
    loadDealings(client, { since: addDays(todaySLT(), -DEALINGS_DAYS) }),
    loadFootprintsSafely(client),
  ]);
  const trackedIds = new Set<number>([...(holdings ?? []), ...(watchlist ?? [])].map((row) => row.stock_id));

  const rows = ((signals ?? []) as ActivityRow[]).filter((row) => {
    if (scope === 'mine' && !trackedIds.has(row.stock_id)) return false;
    const isDisclosure = row.signal_type.startsWith('disclosure_');
    if (kind === 'disclosure' && !isDisclosure) return false;
    if (kind === 'price' && isDisclosure) return false;
    return true;
  });

  // Your stocks: every dealing. Whole market: only stocks where the net amount is meaningful.
  const dealingSummaries = summariseByStock(dealings).filter((summary) => {
    if (scope === 'mine') return trackedIds.has(summary.stockId);
    return isMeaningful(summary);
  });
  const showDealings = kind !== 'price';

  const byDate = new Map<string, ActivityRow[]>();
  for (const row of rows) byDate.set(row.trade_date, [...(byDate.get(row.trade_date) ?? []), row]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Unusual activity</h1>
        <p className="mt-1 text-sm muted">
          Footprints big buyers and sellers leave in public CSE data: volume spikes, steady buying, large trades, breakouts, 5% stake changes,
          director dealings and take-over offers. These are research flags, not buy signals. Rumour-driven jumps in small stocks are often
          pump-and-dump schemes, so check the risk level.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {SCOPES.map((option) => (
          <Link key={option.key} href={filterLink(option.key, kind)} className={`btn ${scope === option.key ? 'font-semibold' : 'muted'}`}>
            {option.label}
          </Link>
        ))}
        <span className="mx-1 self-center muted">·</span>
        {KINDS.map((option) => (
          <Link key={option.key} href={filterLink(scope, option.key)} className={`btn ${kind === option.key ? 'font-semibold' : 'muted'}`}>
            {option.label}
          </Link>
        ))}
      </div>

      {kind !== 'disclosure' && <FootprintsCard footprints={footprints} />}

      {showDealings && <MarketDealingsCard summaries={dealingSummaries} days={DEALINGS_DAYS} trackedIds={trackedIds} />}

      {rows.length === 0 && (
        <p className="card text-sm muted">
          Nothing unusual in the last {LOOKBACK_DAYS} days{scope === 'mine' ? ' for your holdings and watchlist. Try "Whole market".' : '.'}
        </p>
      )}

      {Array.from(byDate, ([date, dateRows]) => (
        <section key={date} className="space-y-3">
          <h2 className="font-semibold">{date}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {dateRows.map((row) => {
              const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
              const details = row.details ?? {};
              const label = details.label ?? TYPE_LABELS[row.signal_type] ?? row.signal_type;
              const riskReasons: string[] = Array.isArray(details.risk_reasons) ? details.risk_reasons : [];
              return (
                <Link key={`${row.stock_id}-${row.signal_type}`} href={`/stocks/${encodeURIComponent(stock?.symbol ?? '')}`} className="card card-interactive block">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold">
                        {stock?.symbol}
                        {trackedIds.has(row.stock_id) && <span className="ml-2 text-xs font-normal muted">yours</span>}
                      </div>
                      <div className="text-xs muted">
                        {stock?.name}
                        {stock?.sector ? ` · ${stock.sector}` : ''}
                      </div>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${row.severity === 'high' ? 'bg-strongbuy text-white' : 'tone-up'}`}>
                      {label}
                    </span>
                  </div>
                  <p className="mt-2 text-sm">{details.reason}</p>
                  {details.price_change_5d_pct !== undefined && details.price_change_5d_pct !== null && (
                    <p className="mt-1 text-xs muted">
                      Price 1 day {formatPercent(details.price_change_1d_pct)} · 5 days {formatPercent(details.price_change_5d_pct)}
                    </p>
                  )}
                  {details.title && <p className="mt-1 text-xs muted">{details.title}</p>}
                  {row.risk_level && (
                    <p className={`mt-2 inline-block rounded px-2 py-0.5 text-xs font-medium ${RISK_STYLES[row.risk_level] ?? ''}`}>
                      Pump-and-dump risk: {row.risk_level}
                      {riskReasons.length > 0 ? ` (${riskReasons.join(', ')})` : ''}
                    </p>
                  )}
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      <p className="text-xs muted">
        Built from public CSE data only. Trading on non-public (insider) information is illegal under the SEC Act No. 19 of 2021.
      </p>
    </div>
  );
}
