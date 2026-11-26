// News page (/news): summarised news with filters (stock, source, days); filtering updates the page in place.
import { getCurrentUser } from '@/lib/db/session';
import Form from 'next/form';
import { NewsItem } from '@/components/NewsItem';
import FilterSubmitButton from '@/components/FilterSubmitButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'News' };

const FETCH_LIMIT = 200;
const DEFAULT_DAYS = 7;

interface NewsSearchParams {
  stock?: string;
  sentiment?: string;
  impact?: string;
  source?: string;
  days?: string;
}

export default async function NewsPage({ searchParams }: { searchParams: Promise<NewsSearchParams> }) {
  const filters = await searchParams;
  const { client } = await getCurrentUser();
  const days = Number(filters.days) > 0 ? Number(filters.days) : DEFAULT_DAYS;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const stockResult = await client.from('stocks').select('id, symbol').in('id', (await client.from('holdings').select('stock_id')).data?.map((row) => row.stock_id) ?? [-1]);
  const trackedStocks = stockResult.data ?? [];

  const selectedStock = trackedStocks.find((stock) => stock.symbol === filters.stock);
  const linkSelect = selectedStock ? 'article_stock_links!inner(stock_id),' : '';
  let query = client
    .from('news_articles')
    .select(`id, title, url, source, published_at, ${linkSelect} article_summaries(summary, sentiment, impact)`)
    .neq('status', 'skipped')
    .gte('published_at', since)
    .order('published_at', { ascending: false })
    .limit(FETCH_LIMIT);
  if (selectedStock) query = query.eq('article_stock_links.stock_id', selectedStock.id);
  if (filters.source) query = query.eq('source', filters.source);
  const { data: articles } = await query;

  const rows = ((articles ?? []) as any[])
    .map((article) => ({ ...article, summary: Array.isArray(article.article_summaries) ? article.article_summaries[0] : article.article_summaries }))
    .filter((article) => {
      if (filters.impact && article.summary?.impact !== filters.impact) return false;
      if (filters.sentiment === 'positive' && !(article.summary?.sentiment > 0.2)) return false;
      if (filters.sentiment === 'negative' && !(article.summary?.sentiment < -0.2)) return false;
      return true;
    });

  const sources = Array.from(new Set(((articles ?? []) as any[]).map((article) => article.source))).sort();

  return (
    <div className="space-y-4">
      <h1 className="page-title">News feed</h1>
      {/* next/form: filtering updates the page in place (no full reload) and keeps the scroll position */}
      <Form action="/news" scroll={false} className="card grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <select className="input" name="stock" defaultValue={filters.stock ?? ''}>
          <option value="">All holdings</option>
          {trackedStocks.map((stock) => (
            <option key={stock.id} value={stock.symbol}>
              {stock.symbol}
            </option>
          ))}
        </select>
        <select className="input" name="sentiment" defaultValue={filters.sentiment ?? ''}>
          <option value="">Any sentiment</option>
          <option value="positive">Positive</option>
          <option value="negative">Negative</option>
        </select>
        <select className="input" name="impact" defaultValue={filters.impact ?? ''}>
          <option value="">Any impact</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select className="input" name="source" defaultValue={filters.source ?? ''}>
          <option value="">All sources</option>
          {sources.map((source) => (
            <option key={source} value={source}>
              {source}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <select className="input" name="days" defaultValue={String(days)}>
            <option value="1">1 day</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
          </select>
          <FilterSubmitButton>
            Filter
          </FilterSubmitButton>
        </div>
      </Form>

      <p className="text-sm muted">{rows.length} articles</p>
      <div className="space-y-3">
        {rows.map((article) => (
          <NewsItem
            key={article.id}
            title={article.title}
            url={article.url}
            source={article.source}
            publishedAt={article.published_at}
            summary={article.summary?.summary}
            sentiment={article.summary?.sentiment}
            impact={article.summary?.impact}
          />
        ))}
      </div>
    </div>
  );
}
