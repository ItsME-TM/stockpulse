import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { NewsItem } from '@/components/NewsItem';
import { PriceChart } from '@/components/PriceChart';
import { SignalBadge } from '@/components/SignalBadge';

export const dynamic = 'force-dynamic';

const CHART_DAYS = 180;
const NEWS_LIMIT = 30;
const HISTORY_LIMIT = 30;

function bulletList(items: unknown) {
  const list = Array.isArray(items) ? (items as string[]) : [];
  if (list.length === 0) return <p className="text-sm muted">-</p>;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {list.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

export default async function StockDetailPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol: rawSymbol } = await params;
  const symbol = decodeURIComponent(rawSymbol);
  const { client } = await getCurrentUser();

  const { data: stock } = await client.from('stocks').select('id, symbol, name, sector').eq('symbol', symbol).maybeSingle();
  if (!stock) notFound();

  const [{ data: prices }, { data: analyses }, { data: indicators }, { data: holding }, { data: links }, { data: outcomes }] = await Promise.all([
    client.from('price_daily').select('trade_date, close').eq('stock_id', stock.id).order('trade_date', { ascending: false }).limit(CHART_DAYS),
    client.from('stock_analysis').select('*').eq('stock_id', stock.id).order('analysis_date', { ascending: false }).limit(HISTORY_LIMIT),
    client.from('indicators_daily').select('*').eq('stock_id', stock.id).order('trade_date', { ascending: false }).limit(1).maybeSingle(),
    client.from('holdings').select('quantity, avg_cost').eq('stock_id', stock.id).maybeSingle(),
    client
      .from('article_stock_links')
      .select('relevance, news_articles!inner(id, title, url, source, published_at, article_summaries(summary, sentiment, impact))')
      .eq('stock_id', stock.id)
      .order('news_articles(published_at)', { ascending: false })
      .limit(NEWS_LIMIT),
    client.from('prediction_outcomes').select('hit_5d, ret_5d, stock_analysis!inner(stock_id)').eq('stock_analysis.stock_id', stock.id),
  ]);

  const chartPoints = (prices ?? []).map((row) => ({ date: row.trade_date, close: Number(row.close) })).reverse();
  const today = analyses?.[0];
  const lastClose = chartPoints.at(-1)?.close ?? null;
  const pnl = holding && lastClose ? ((lastClose - Number(holding.avg_cost)) / Number(holding.avg_cost)) * 100 : null;

  const scored = (outcomes ?? []).filter((row) => row.hit_5d !== null);
  const hits = scored.filter((row) => row.hit_5d).length;

  const indicatorRows: [string, string][] = indicators
    ? [
        ['RSI(14)', formatNumber(indicators.rsi14, 1)],
        ['SMA20 / SMA50', `${formatNumber(indicators.sma20)} / ${formatNumber(indicators.sma50)}`],
        ['MACD / signal', `${formatNumber(indicators.macd)} / ${formatNumber(indicators.macd_signal)}`],
        ['Volume vs 20d avg', `${formatNumber(indicators.vol_ratio_20d, 1)}x`],
        ['From 52w high / low', `${formatPercent(indicators.pct_from_52w_high)} / ${formatPercent(indicators.pct_from_52w_low)}`],
        ['ATR(14)', formatNumber(indicators.atr14)],
      ]
    : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-bold">{stock.symbol}</h1>
          <p className="text-sm muted">
            {stock.name}
            {stock.sector ? ` · ${stock.sector}` : ''}
          </p>
        </div>
        <SignalBadge signal={today?.signal} />
        {today?.confidence !== null && today?.confidence !== undefined && <span className="text-sm muted">confidence {Math.round(today.confidence * 100)}%</span>}
        <div className="ml-auto text-right">
          <div className="text-2xl font-bold">{formatNumber(lastClose)}</div>
          {pnl !== null && <div className="text-sm muted">your P&amp;L {formatPercent(pnl)}</div>}
        </div>
      </header>

      <section className="card">
        <PriceChart points={chartPoints} markers={(analyses ?? []).map((row) => ({ date: row.analysis_date, signal: row.signal }))} />
      </section>

      {today && (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="card space-y-3">
            <h2 className="font-semibold">Today&apos;s analysis ({today.analysis_date})</h2>
            <p className="text-sm">{today.news_summary}</p>
            <p className="text-sm muted">{today.outlook}</p>
            {today.model === 'quant-only' && <p className="text-xs text-orange-700">Quant-only: the LLM budget or model was unavailable for this run.</p>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <h3 className="text-sm font-semibold">Bull points</h3>
                {bulletList(today.bull_points)}
              </div>
              <div>
                <h3 className="text-sm font-semibold">Bear points</h3>
                {bulletList(today.bear_points)}
              </div>
            </div>
            <div>
              <h3 className="text-sm font-semibold">Risks</h3>
              {bulletList(today.risks)}
            </div>
          </div>
          <div className="card space-y-3">
            <div>
              <h3 className="text-sm font-semibold">If you hold it</h3>
              <p className="text-sm">{today.action_for_holder ?? '-'}</p>
            </div>
            <div>
              <h3 className="text-sm font-semibold">If you do not hold it</h3>
              <p className="text-sm">{today.action_for_new_buyer ?? '-'}</p>
            </div>
            <p className="text-sm">
              Support {formatNumber(today.support)} · Resistance {formatNumber(today.resistance)}
            </p>
            <p className="text-xs muted">
              Score {formatNumber(today.final_score, 0)} (quant {formatNumber(today.quant_score, 0)}) · model {today.model}
            </p>
            <table className="w-full">
              <tbody>
                {indicatorRows.map(([label, value]) => (
                  <tr key={label}>
                    <td className="table-cell muted">{label}</td>
                    <td className="table-cell text-right">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs muted">AI-generated research aid, not financial advice.</p>
          </div>
        </section>
      )}

      <section className="card">
        <h2 className="mb-2 font-semibold">Signal history</h2>
        <p className="mb-2 text-xs muted">
          Accuracy for this stock: {scored.length > 0 ? `${hits}/${scored.length} signals right after 5 days` : 'not enough scored signals yet'}
        </p>
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Date</th>
              <th className="table-cell">Signal</th>
              <th className="table-cell">Confidence</th>
              <th className="table-cell">Score</th>
            </tr>
          </thead>
          <tbody>
            {(analyses ?? []).map((row) => (
              <tr key={row.id}>
                <td className="table-cell">{row.analysis_date}</td>
                <td className="table-cell">
                  <SignalBadge signal={row.signal} />
                </td>
                <td className="table-cell">{row.confidence !== null ? `${Math.round(row.confidence * 100)}%` : '-'}</td>
                <td className="table-cell">{formatNumber(row.final_score, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">News timeline</h2>
        {(links ?? []).length === 0 && <p className="text-sm muted">No linked news yet.</p>}
        {(links ?? []).map((link: any) => {
          const article = link.news_articles;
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
      </section>
    </div>
  );
}
