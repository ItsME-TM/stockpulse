// One news article card: source, time, sentiment chip, title link and summary.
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
  if (sentiment > 0.2) return <span className="rounded-full tone-up px-2 py-0.5 text-xs font-medium">Positive</span>;
  if (sentiment < -0.2) return <span className="rounded-full tone-down px-2 py-0.5 text-xs font-medium">Negative</span>;
  return <span className="rounded-full tone-neutral px-2 py-0.5 text-xs font-medium">Neutral</span>;
}

export function NewsItem({ title, url, source, publishedAt, summary, sentiment, impact }: NewsItemProps) {
  return (
    <article className="card">
      <div className="flex flex-wrap items-center gap-2 text-xs muted">
        <span>{source.replace(/_/g, ' ')}</span>
        {publishedAt && <span>{new Date(publishedAt).toLocaleString('en-LK', { dateStyle: 'medium', timeStyle: 'short' })}</span>}
        {sentimentChip(sentiment)}
        {impact && <span className="rounded-full tone-neutral px-2 py-0.5">{impact} impact</span>}
      </div>
      <a href={url} target="_blank" rel="noopener noreferrer" className="mt-1 block font-medium hover:underline">
        {title}
      </a>
      {summary && <p className="mt-1 text-sm muted">{summary}</p>}
    </article>
  );
}
