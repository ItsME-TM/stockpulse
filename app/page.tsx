// Dashboard (/): market brief and mood, portfolio value, ASPI / S&P SL20 mini charts, your signals and top news.
import Link from 'next/link';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent, getLastCloses, getLatestAnalyses } from '@/lib/db/queries';
import { MoodGauge } from '@/components/MoodGauge';
import { NewsItem } from '@/components/NewsItem';
import { PriceChart } from '@/components/PriceChart';
import { StockCard } from '@/components/StockCard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dashboard' };

const TOP_NEWS_COUNT = 5;
const SPARKLINE_DAYS = 30;

export default async function DashboardPage() {
  const { client } = await getCurrentUser();

  // Everything that does not depend on the holdings runs in the first parallel batch.
  const [{ data: brief }, { data: indexRows }, { data: holdings }, { data: news }] = await Promise.all([
    client.from('market_brief').select('*').order('brief_date', { ascending: false }).limit(1).maybeSingle(),
    client.from('index_daily').select('index_code, trade_date, value, change_pct').order('trade_date', { ascending: false }).limit(SPARKLINE_DAYS * 2),
    client.from('holdings').select('quantity, avg_cost, stock_id, stocks(symbol, name)'),
    client
      .from('news_articles')
      .select('id, title, url, source, published_at, article_summaries!inner(summary, sentiment, impact)')
      .gte('published_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order('published_at', { ascending: false })
      .limit(TOP_NEWS_COUNT),
  ]);

  const stockIds = (holdings ?? []).map((holding) => holding.stock_id as number);
  const [{ latest, previous }, closes] = await Promise.all([getLatestAnalyses(client, stockIds), getLastCloses(client, stockIds)]);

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

  const indexByCode = (code: string) => (indexRows ?? []).filter((row) => row.index_code === code).reverse();
  const aspi = indexByCode('ASPI');
  const sl20 = indexByCode('SPSL20');

  return (
    <div className="space-y-6">
      <section className="grid gap-4 md:grid-cols-3">
        <div className="card md:col-span-2">
          <h2 className="mb-1 font-semibold">{brief?.headline ?? 'No market brief yet'}</h2>
          <p className="mb-3 text-sm muted">{brief?.summary ?? 'Run the market-brief job from the Admin page to generate one.'}</p>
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
                {formatNumber(rows.at(-1)?.value)} <span className="muted">{formatPercent(rows.at(-1)?.change_pct)}</span>
              </span>
            </div>
            <PriceChart compact points={rows.map((row) => ({ date: row.trade_date, close: Number(row.value) }))} />
          </div>
        ))}
      </section>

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
