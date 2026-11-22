interface NewsItemProps {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  summary?: string | null;
  sentiment?: number | null;
  impact?: string | null;
}

function sentimentChip(sentiment: number | null | undefined) {
  if (sentiment === null || sentiment === undefined) return null;
  if (sentiment > 0.2) return <span className="rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-800">Positive</span>;
  if (sentiment < -0.2) return <span className="rounded bg-orange-100 px-1.5 py-0.5 text-xs text-orange-800">Negative</span>;
  return <span className="rounded bg-gray-200 px-1.5 py-0.5 text-xs text-gray-800">Neutral</span>;
}

export function NewsItem({ title, url, source, publishedAt, summary, sentiment, impact }: NewsItemProps) {
  return (
    <article className="card">
      <div className="flex flex-wrap items-center gap-2 text-xs muted">
        <span>{source.replace(/_/g, ' ')}</span>
        {publishedAt && <span>{new Date(publishedAt).toLocaleString('en-LK', { dateStyle: 'medium', timeStyle: 'short' })}</span>}
        {sentimentChip(sentiment)}
        {impact && <span className="rounded border px-1.5 py-0.5">{impact} impact</span>}
      </div>
      <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1 block font-medium hover:underline">
        {title}
      </a>
      {summary && <p className="mt-1 text-sm muted">{summary}</p>}
    </article>
  );
}
