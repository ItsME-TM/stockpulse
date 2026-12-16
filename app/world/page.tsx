// World prices page (/world): oil, gas, gold and other prices Sri Lankan companies depend on, with their 20-day trend.
import Link from 'next/link';
import { getCurrentUser } from '@/lib/db/session';
import { formatPercent } from '@/lib/db/queries';
import { PriceChart } from '@/components/PriceChart';
import { CommodityGroup, USD_LKR_CODE } from '@/lib/commodities/catalogue';
import { loadCommodityTrends } from '@/lib/commodities/load';
import { CommodityTrend, formatPrice, sectorEffects, stockCommodityEffect, trendWindowLabel, trendWord } from '@/lib/commodities/trend';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'World prices' };

const GROUP_ORDER: CommodityGroup[] = ['Energy', 'Metals', 'Food & farming', 'Currency'];
const GOOD_STYLE = 'tone-up';
const BAD_STYLE = 'tone-down';

interface TrackedRow {
  stock_id: number;
  stocks: { symbol: string; name: string; sector: string | null } | { symbol: string; name: string; sector: string | null }[] | null;
}

// A rising price is good for some stocks and bad for others, so the trend badge only says "this moved a lot".
function trendStyle(trend: CommodityTrend): string {
  if (trend.direction === 0) return 'muted border';
  return 'tone-warn';
}

function scoreStyle(score: number): string {
  if (score > 0) return GOOD_STYLE;
  if (score < 0) return BAD_STYLE;
  return 'muted';
}

function CommodityCard({ trend, usdLkr }: { trend: CommodityTrend; usdLkr: number | null }) {
  const { commodity } = trend;
  const effects = sectorEffects(trend);
  const localView = commodity.localView && trend.latest !== null && usdLkr ? commodity.localView(trend.latest, usdLkr) : null;

  return (
    <div className="card space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold">{commodity.name}</div>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${trendStyle(trend)}`} style={{ borderColor: 'var(--line)' }}>
          {trendWord(trend)}
        </span>
      </div>
      <div>
        <span className="stat-value">{trend.latest === null ? '-' : formatPrice(trend.latest)}</span>
        <span className="ml-1 text-xs muted">{commodity.unit}</span>
      </div>
      <div className="text-xs muted">
        {trend.change1dPct !== null && `1 day ${formatPercent(trend.change1dPct)} · `}
        {trendWindowLabel(commodity)} {formatPercent(trend.change20dPct)}
        {trend.latestDate ? ` · ${trend.latestDate}` : ''}
      </div>
      <PriceChart points={trend.points} compact valueLabel={commodity.unit} fullTitle={`${commodity.name} (${commodity.unit})`} />
      {localView && <p className="text-sm">{localView}.</p>}
      <p className="text-xs muted">{commodity.whyItMatters}</p>
      {commodity.factorKey && effects.length === 0 && (
        <p className="text-xs muted">Steady over the last month, so no big effect on Sri Lankan stocks right now.</p>
      )}
      {effects.length > 0 && (
        <ul className="space-y-1 text-xs">
          {effects.map((effect) => (
            <li key={effect.sector}>
              <span className={`mr-1 rounded px-1.5 py-0.5 font-medium ${effect.effect > 0 ? GOOD_STYLE : BAD_STYLE}`}>
                {effect.effect > 0 ? 'Helps' : 'Hurts'}
              </span>
              {effect.sector}: {effect.why}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function WorldPage() {
  const { client } = await getCurrentUser();
  const [trends, { data: holdings }, { data: watchlist }] = await Promise.all([
    loadCommodityTrends(client),
    client.from('holdings').select('stock_id, stocks(symbol, name, sector)'),
    client.from('watchlist').select('stock_id, stocks(symbol, name, sector)'),
  ]);

  const usdLkr = trends.find((trend) => trend.commodity.code === USD_LKR_CODE)?.latest ?? null;
  const hasPrices = trends.some((trend) => trend.latest !== null);

  // Holdings first, then watchlist stocks that are not already held.
  const holdingIds = new Set((holdings ?? []).map((row) => row.stock_id));
  const tracked = new Map<number, { symbol: string; name: string; sector: string | null; isHolding: boolean }>();
  for (const row of [...((holdings ?? []) as TrackedRow[]), ...((watchlist ?? []) as TrackedRow[])]) {
    const stock = Array.isArray(row.stocks) ? row.stocks[0] : row.stocks;
    if (!stock || tracked.has(row.stock_id)) continue;
    tracked.set(row.stock_id, { ...stock, isHolding: holdingIds.has(row.stock_id) });
  }
  const stockEffects = Array.from(tracked.values())
    .map((stock) => ({ stock, effect: stockCommodityEffect(stock.symbol, stock.sector, trends) }))
    .sort((a, b) => Math.abs(b.effect.score) - Math.abs(a.effect.score));
  const affected = stockEffects.filter((entry) => entry.effect.items.length > 0);
  const notAffected = stockEffects.filter((entry) => entry.effect.items.length === 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">World prices</h1>
        <p className="mt-1 text-sm muted">
          World prices that Sri Lankan companies pay or earn, in US dollars. &quot;Rising&quot; or &quot;Falling&quot; means a big move over the
          last month (about 20 trading days); smaller moves count as steady. Under the prices you can see what the current moves mean for
          each of your stocks.
        </p>
        {usdLkr && <p className="mt-1 text-sm">1 US dollar = Rs {formatPrice(usdLkr)}</p>}
      </div>

      {!hasPrices && <p className="card text-sm muted">No world prices yet. Run &quot;World prices&quot; in Admin.</p>}

      {hasPrices &&
        GROUP_ORDER.map((group) => {
          const groupTrends = trends.filter((trend) => trend.commodity.group === group);
          if (groupTrends.length === 0) return null;
          return (
            <section key={group} className="space-y-3">
              <h2 className="font-semibold">{group}</h2>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {groupTrends.map((trend) => (
                  <CommodityCard key={trend.commodity.code} trend={trend} usdLkr={usdLkr} />
                ))}
              </div>
            </section>
          );
        })}

      {hasPrices && (
        <section className="space-y-3">
          <h2 className="font-semibold">What this means for your stocks</h2>
          {tracked.size === 0 && (
            <p className="card text-sm muted">
              No holdings or watchlist stocks yet. <Link href="/portfolio" className="underline">Add them on the Portfolio page</Link>.
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {affected.map(({ stock, effect }) => (
              <Link key={stock.symbol} href={`/stocks/${encodeURIComponent(stock.symbol)}`} className="card card-interactive block space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {stock.symbol}
                      <span className="ml-2 text-xs font-normal muted">{stock.isHolding ? 'you hold' : 'watchlist'}</span>
                    </div>
                    <div className="text-xs muted">
                      {stock.name}
                      {stock.sector ? ` · ${stock.sector}` : ''}
                    </div>
                  </div>
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${scoreStyle(effect.score)}`}>{effect.label}</span>
                </div>
                <ul className="space-y-1 text-sm">
                  {effect.items.map((item) => (
                    <li key={item.commodity}>
                      <span className={`mr-1 rounded px-1.5 py-0.5 text-xs font-medium ${item.effect > 0 ? GOOD_STYLE : BAD_STYLE}`}>
                        {item.effect > 0 ? 'Good' : 'Bad'}
                      </span>
                      {item.commodity} is {item.move.charAt(0).toLowerCase() + item.move.slice(1)}: {item.why}.
                    </li>
                  ))}
                </ul>
              </Link>
            ))}
          </div>
          {notAffected.length > 0 && (
            <p className="text-sm muted">
              Not much affected by world prices right now: {notAffected.map((entry) => entry.stock.symbol).join(', ')}
              {notAffected.some((entry) => !entry.stock.sector || entry.stock.sector === 'Unknown')
                ? '. Some of these have no sector yet; run "Sync sectors" in Admin.'
                : '.'}
            </p>
          )}
        </section>
      )}

      <p className="text-xs muted">
        World prices are futures prices from Yahoo Finance and can be delayed. Local prices also include shipping, taxes and margins, so use the
        rupee figures as a guide only.
      </p>
    </div>
  );
}
