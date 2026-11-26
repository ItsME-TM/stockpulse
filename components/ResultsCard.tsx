// Card: the latest company results (strong / weak / mixed) in plain words.
import { RESULTS_NOTE, resultsSummary, ResultsVerdict } from '@/lib/fundamentals/results';
import { ResultsRow } from '@/lib/fundamentals/results-load';

const VERDICT_STYLES: Record<ResultsVerdict, string> = {
  strong: 'tone-up',
  weak: 'tone-down',
  mixed: 'tone-neutral',
  unknown: 'tone-neutral',
};

const VERDICT_LABELS: Record<ResultsVerdict, string> = {
  strong: 'Profit up strongly',
  weak: 'Profit down sharply',
  mixed: 'Little changed',
  unknown: 'No comparison',
};

// The newest quarterly report, compared with the same period last year.
export function ResultsCard({ results }: { results: ResultsRow }) {
  const summary = resultsSummary(results.figures);
  return (
    <section className="card space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Latest results</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${VERDICT_STYLES[summary.verdict]}`}>{VERDICT_LABELS[summary.verdict]}</span>
      </div>
      <p className="text-sm">{summary.headline}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {summary.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-xs muted">
        {RESULTS_NOTE}
        {results.figures.url && (
          <>
            {' '}
            <a href={results.figures.url} target="_blank" rel="noreferrer" className="underline">
              Open the report
            </a>
          </>
        )}
      </p>
    </section>
  );
}
