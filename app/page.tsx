// Dashboard (/): one-line market summary and mood, portfolio value, ASPI / S&P SL20 mini charts, the market overview
// chart, your signals and top news.
import Link from 'next/link';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent, getLastCloses, getLatestAnalyses } from '@/lib/db/queries';
import { addDays, todaySLT } from '@/lib/dates';
import { loadCloses } from '@/lib/performance/load';
import { IndexRow, oneLineBrief, overviewDays } from '@/lib/market/overview';
import { loadDayBreadth } from '@/lib/market/overview-load';
import { MarketOverviewChart } from '@/components/MarketOverviewChart';
import { MoodGauge } from '@/components/MoodGauge';
import { NewsItem } from '@/components/NewsItem';
import { PriceChart } from '@/components/PriceChart';
import { StockCard } from '@/components/StockCard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dashboard' };

const TOP_NEWS_COUNT = 5;
const SPARKLINE_DAYS = 30;
const OVERVIEW_CALENDAR_DAYS = 380; // a little over a year, for the 1Y range

export default async function DashboardPage() {
  const { client } = await getCurrentUser();

  // Everything that does not depend on the holdings runs in the first parallel batch.
  const overviewStart = addDays(todaySLT(), -OVERVIEW_CALENDAR_DAYS);
  const [{ data: brief }, { data: indexRows }, { data: holdings }, { data: news }, breadth] = await Promise.all([
    client.from('market_brief').select('*').order('brief_date', { ascending: false }).limit(1).maybeSingle(),
    client
      .from('index_daily')
      .select('index_code, trade_date, value, change_pct, turnover')
      .in('index_code', ['ASPI', 'SPSL20'])
      .gte('trade_date', overviewStart)
      .order('trade_date', { ascending: true })
      .limit(1000),
    client.from('holdings').select('quantity, avg_cost, stock_id, stocks(symbol, name)'),
    client
      .from('news_articles')
      .select('id, title, url, source, published_at, article_summaries!inner(summary, sentiment, impact)')
      .gte('published_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order('published_at', { ascending: false })
      .limit(TOP_NEWS_COUNT),
    loadDayBreadth(client),
  ]);

  const stockIds = (holdings ?? []).map((holding) => holding.stock_id as number);
  const [{ latest, previous }, closes, history] = await Promise.all([
    getLatestAnalyses(client, stockIds),
    getLastCloses(client, stockIds),
    loadCloses(client, stockIds, overviewStart),
  ]);

  let portfolioValue = 0;
  let portfolioCost = 0;
  const cards = (holdings ?? []).map((holding: any) => {
    const stock = Array.isArray(holding.stocks) ? holding.stocks[0] : holding.stocks;
    const close = closes.get(holding.stock_id)?.close ?? null;
    const quantity = Number(holding.quantity);
    const cost = Number(holding.avg_cost);
    if (close !== null) {
      portfolioValue += close * quantity;
      portfolioCost += cost * quantity;
    }
    const analysis = latest.get(holding.stock_id);
    return {
      key: holding.stock_id as number,
      symbol: stock?.symbol ?? '?',
      name: stock?.name ?? '',
      close,
      pnlPercent: close !== null ? ((close - cost) / cost) * 100 : null,
      signal: analysis?.signal,
      previousSignal: previous.get(holding.stock_id)?.signal,
      confidence: analysis?.confidence,
      reason: analysis?.outlook,
    };
  });
  const pnl = portfolioValue - portfolioCost;

  // Oldest first, a year of each index: the overview chart uses all of it, the mini charts the last month.
  const indexByCode = (code: string): IndexRow[] =>
    (indexRows ?? [])
      .filter((row) => row.index_code === code && row.value !== null)
      .map((row) => ({
        date: row.trade_date as string,
        value: Number(row.value),
        changePct: row.change_pct === null ? null : Number(row.change_pct),
        turnover: row.turnover === null ? null : Number(row.turnover),
      }));
  const aspiYear = indexByCode('ASPI');
  const sl20Year = indexByCode('SPSL20');
  const aspi = aspiYear.slice(-SPARKLINE_DAYS);
  const sl20 = sl20Year.slice(-SPARKLINE_DAYS);
  const overview = overviewDays(
    aspiYear,
    sl20Year,
    (holdings ?? []).map((holding: any) => ({ quantity: Number(holding.quantity), closes: history.get(holding.stock_id) ?? [] })),
  );
  const briefLine = oneLineBrief({ aspi: aspi.at(-1) ?? null, sl20: sl20.at(-1) ?? null, breadth });

  return (
    <div className="space-y-6">
      <section className="grid gap-4 md:grid-cols-3">
        <div className="card md:col-span-2">
          <p className="mb-3 font-semibold leading-snug">{briefLine ?? brief?.headline ?? 'No market data yet.'}</p>
          {brief?.summary && (
            <details className="mb-3 text-sm">
              <summary className="cursor-pointer muted">Read the full brief</summary>
              <p className="mt-2 muted">{brief.summary}</p>
            </details>
          )}
          <MoodGauge mood={brief?.mood} score={brief?.mood_score} />
        </div>
        <div className="card">
          <div className="stat-label">Portfolio value</div>
          <div className="stat-value">LKR {formatNumber(portfolioValue, 0)}</div>
          <div className={pnl >= 0 ? 'text-up' : 'text-down'}>
            {formatNumber(pnl, 0)} ({formatPercent(portfolioCost ? (pnl / portfolioCost) * 100 : null)})
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {[
          { label: 'ASPI', rows: aspi },
          { label: 'S&P SL20', rows: sl20 },
        ].map(({ label, rows }) => (
          <div key={label} className="card">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold">{label}</span>
              <span className="text-sm">
                {formatNumber(rows.at(-1)?.value)} <span className="muted">{formatPercent(rows.at(-1)?.changePct)}</span>
              </span>
            </div>
            <PriceChart compact showDates points={rows.map((row) => ({ date: row.date, close: row.value }))} />
          </div>
        ))}
      </section>

      <MarketOverviewChart days={overview} />

      <section>
        <h2 className="mb-2 font-semibold">Your signals</h2>
        {cards.length === 0 ? (
          <p className="text-sm muted">
            No holdings yet. <Link href="/portfolio" className="underline">Add your ATrad holdings</Link>.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map(({ key, ...card }) => (
              <StockCard key={key} {...card} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Top news today</h2>
        <div className="space-y-3">
          {(news ?? []).length === 0 && <p className="text-sm muted">No summarized news in the last 24 hours.</p>}
          {(news ?? []).map((article: any) => {
            const summary = Array.isArray(article.article_summaries) ? article.article_summaries[0] : article.article_summaries;
            return (
              <NewsItem
                key={article.id}
                title={article.title}
                url={article.url}
                source={article.source}
                publishedAt={article.published_at}
                summary={summary?.summary}
                sentiment={summary?.sentiment}
                impact={summary?.impact}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
