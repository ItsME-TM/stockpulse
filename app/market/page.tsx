// Market page (/market): indices, market cheap/expensive gauge, sector heatmap, top movers and which sectors the economy news helps or hurts.
import { getCurrentUser } from '@/lib/db/session';
import { loadPriceDates } from '@/lib/db/latest';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { MoodGauge } from '@/components/MoodGauge';
import { ForeignFlowCard, MarketDayRow } from '@/components/ForeignFlowCard';
import { SectorHeatmap } from '@/components/SectorHeatmap';
import { loadSectorMoves } from '@/lib/market/sectors-load';
import { MarketValueCard } from '@/components/MarketValueCard';
import { BreadthCard } from '@/components/BreadthCard';
import { loadBreadth } from '@/lib/market/breadth-load';
import { loadMarketValuation } from '@/lib/market/valuation-load';
import { loadRecentMacroEvents } from '@/lib/macro/events';
import { sectorExposure } from '@/lib/macro/exposure';
import { eventLabel, SECTOR } from '@/lib/macro/factors';
import NumberPop from '@/components/NumberPop';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Market' };

const BRIEF_HISTORY_DAYS = 14;
const FLOW_DAYS_SHOWN = 90;
const MOVERS_COUNT = 8;

interface Mover {
  symbol: string;
  name: string;
  change: number;
  sector: string | null;
}

async function loadMovers(client: Awaited<ReturnType<typeof getCurrentUser>>['client']) {
  // The two newest price dates are cached and shared, so the movers need only the price rows themselves.
  const { latest: latestDate, previous: priorDate } = await loadPriceDates();
  if (!latestDate) return { movers: [] as Mover[], latestDate: null };
  if (!priorDate) return { movers: [] as Mover[], latestDate };

  const [{ data: prices }, { data: stocks }] = await Promise.all([
    client.from('price_daily').select('stock_id, trade_date, close').in('trade_date', [latestDate, priorDate]),
    client.from('stocks').select('id, symbol, name, sector'),
  ]);
  const latest = new Map<number, number>();
  const earlier = new Map<number, number>();
  for (const row of prices ?? []) (row.trade_date === latestDate ? latest : earlier).set(row.stock_id, Number(row.close));

  const movers: Mover[] = [];
  for (const stock of stocks ?? []) {
    const now = latest.get(stock.id);
    const before = earlier.get(stock.id);
    if (now === undefined || !before) continue;
    movers.push({ symbol: stock.symbol, name: stock.name, sector: stock.sector, change: ((now - before) / before) * 100 });
  }
  return { movers, latestDate };
}

export default async function MarketPage() {
  const { client } = await getCurrentUser();
  const [{ data: briefs }, { data: indexRows }, { movers, latestDate }, macroEvents, { data: marketDays }, sectorHeat, valuation, breadth] = await Promise.all([
    client.from('market_brief').select('*').order('brief_date', { ascending: false }).limit(BRIEF_HISTORY_DAYS),
    client.from('index_daily').select('*').order('trade_date', { ascending: false }).limit(10),
    loadMovers(client),
    loadRecentMacroEvents(client),
    client
      .from('market_daily')
      .select('trade_date, foreign_net, foreign_purchase, foreign_sales, market_per, market_pbv, market_dy')
      .order('trade_date', { ascending: false })
      .limit(FLOW_DAYS_SHOWN),
    loadSectorMoves(client),
    loadMarketValuation(client),
    loadBreadth(),
  ]);
  // ASPI over the same days as the foreign flow chart, for context under it.
  const oldestFlowDay = (marketDays ?? []).at(-1)?.trade_date ?? null;
  const { data: aspiRows } = oldestFlowDay
    ? await client.from('index_daily').select('trade_date, value').eq('index_code', 'ASPI').gte('trade_date', oldestFlowDay).order('trade_date')
    : { data: [] as { trade_date: string; value: number }[] };

  // Which sectors recent economy events help or hurt (strongest first, neutral ones hidden).
  const sectorExposures = Object.values(SECTOR)
    .map((sector) => ({ sector, exposure: sectorExposure(sector, macroEvents) }))
    .filter((entry) => entry.exposure.score !== 0)
    .sort((a, b) => b.exposure.score - a.exposure.score);

  const gainers = [...movers].sort((a, b) => b.change - a.change).slice(0, MOVERS_COUNT);
  const losers = [...movers].sort((a, b) => a.change - b.change).slice(0, MOVERS_COUNT);

  // Sector heat map: average daily change per sector (only works when stocks.sector is filled in).
  const sectorTotals = new Map<string, { sum: number; count: number }>();
  for (const mover of movers) {
    if (!mover.sector) continue;
    const entry = sectorTotals.get(mover.sector) ?? { sum: 0, count: 0 };
    sectorTotals.set(mover.sector, { sum: entry.sum + mover.change, count: entry.count + 1 });
  }
  const sectors = Array.from(sectorTotals, ([sector, { sum, count }]) => ({ sector, average: sum / count })).sort((a, b) => b.average - a.average);

  const moverList = (title: string, list: Mover[]) => (
    <div className="card">
      <h3 className="mb-2 font-semibold">{title}</h3>
      <div className="table-scroll">
        <table className="w-full">
          <tbody>
            {list.map((mover) => (
              <tr key={mover.symbol} className="row-hover">
                <td className="table-cell">{mover.symbol}</td>
                <td className="table-cell muted">{mover.name}</td>
                <td className={`table-cell text-right ${mover.change >= 0 ? 'text-up' : 'text-down'}`}>{formatPercent(mover.change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <h1 className="page-title">Market</h1>

      <section className="grid gap-4 md:grid-cols-2">
        {['ASPI', 'SPSL20'].map((code) => {
          const row = (indexRows ?? []).find((entry) => entry.index_code === code);
          return (
            <div key={code} className="card">
              <div className="font-semibold">{code === 'SPSL20' ? 'S&P SL20' : code}</div>
              <div className="stat-value">
                <NumberPop value={formatNumber(row?.value)} />
              </div>
              <div className="text-sm muted">
                {formatPercent(row?.change_pct)} · turnover {formatNumber(row?.turnover, 0)}
              </div>
            </div>
          );
        })}
      </section>

      <BreadthCard breadth={breadth} />

      <MarketValueCard valuation={valuation} />

      <ForeignFlowCard days={(marketDays ?? []) as MarketDayRow[]} aspi={(aspiRows ?? []).map((row) => [row.trade_date, Number(row.value)] as [string, number])} />

      <SectorHeatmap moves={sectorHeat.moves} asOf={sectorHeat.asOf} />

      <section className="grid gap-4 md:grid-cols-2">
        {moverList(`Top gainers${latestDate ? ` (${latestDate})` : ''}`, gainers)}
        {moverList('Top losers', losers)}
      </section>

      {sectors.length > 0 && (
        <section className="card">
          <h3 className="mb-2 font-semibold">Sector heat map</h3>
          <div className="flex flex-wrap gap-2">
            {sectors.map((entry) => (
              <span
                key={entry.sector}
                className={`rounded px-2 py-1 text-xs font-medium ${entry.average >= 0 ? 'tone-up' : 'tone-down'}`}
              >
                {entry.sector} {formatPercent(entry.average)}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="card space-y-3">
        <h3 className="font-semibold">Economy events (last 14 days)</h3>
        {macroEvents.length === 0 && <p className="text-sm muted">No economy events detected yet. They come from the news summaries, or you can add them in Admin.</p>}
        <ul className="space-y-1 text-sm">
          {macroEvents.map((event) => (
            <li key={`${event.event_date}-${event.factor_key}-${event.direction}`}>
              <span className="muted">{event.event_date}</span> · <span className="font-medium">{eventLabel(event.factor_key, event.direction)}</span>
              <span className="text-xs muted"> {event.title}</span>
            </li>
          ))}
        </ul>
        {sectorExposures.length > 0 && (
          <div>
            <p className="mb-2 text-xs muted">What these events mean for each sector:</p>
            <div className="flex flex-wrap gap-2">
              {sectorExposures.map(({ sector, exposure }) => (
                <span
                  key={sector}
                  title={exposure.items.map((item) => `${item.event}: ${item.why}`).join('; ')}
                  className={`rounded px-2 py-1 text-xs font-medium ${exposure.score > 0 ? 'tone-up' : 'tone-down'}`}
                >
                  {sector}: {exposure.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Market brief history</h2>
        {(briefs ?? []).length === 0 && <p className="text-sm muted">No briefs yet.</p>}
        {(briefs ?? []).map((brief) => (
          <article key={brief.brief_date} className="card">
            <div className="text-xs muted">{brief.brief_date}</div>
            <h3 className="font-semibold">{brief.headline}</h3>
            <p className="my-2 text-sm muted">{brief.summary}</p>
            <MoodGauge mood={brief.mood} score={brief.mood_score} />
            <ul className="mt-3 space-y-1 text-sm">
              {((brief.drivers as { factor: string; effect: string }[]) ?? []).map((driver, index) => (
                <li key={index}>
                  <span className="mr-1 font-mono">{driver.effect}</span>
                  {driver.factor}
                </li>
              ))}
            </ul>
            {Array.isArray(brief.sectors_to_watch) && brief.sectors_to_watch.length > 0 && (
              <p className="mt-2 text-xs muted">Sectors to watch: {(brief.sectors_to_watch as string[]).join(', ')}</p>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
