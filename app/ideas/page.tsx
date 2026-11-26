// Ideas page (/ideas): stocks with several independent good signs worth researching, plus the "what happened next" evidence table.
import Link from 'next/link';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { loadIdeas } from '@/lib/ideas/load';
import { IDEAS_NOTE, MIN_DAILY_TURNOVER_RS, MIN_GOOD_SIGNS } from '@/lib/ideas/ideas';
import { loadStudies } from '@/lib/evidence/load';
import { HORIZONS, KIND_LABELS, MIN_CASES, StudyRow, studyVerdict } from '@/lib/evidence/studies';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Ideas' };

function verdictClass(verdict: string): string {
  if (verdict.startsWith('Has tended to beat')) return 'text-up';
  if (verdict.startsWith('Has tended to lag')) return 'text-down';
  return 'muted';
}

function EvidenceTable({ studies }: { studies: StudyRow[] }) {
  const kinds = Array.from(new Set(studies.map((row) => row.kind)));
  return (
    <section className="card space-y-2">
      <div>
        <h2 className="font-semibold">What happened next (evidence from the CSE)</h2>
        <p className="text-sm muted">
          After each kind of event, how the stock did against the ASPI, measured on our own saved history (entry the day after the event).
          &quot;Typical&quot; is the median case. Fewer than {MIN_CASES} cases proves nothing. Updated every Saturday.
        </p>
      </div>
      {kinds.length === 0 ? (
        <p className="text-sm muted">No results yet. The evidence job runs on Saturdays (Admin → Evidence to run it now).</p>
      ) : (
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">After</th>
                {HORIZONS.map((horizon) => (
                  <th key={horizon.days} className="table-cell text-right">
                    vs ASPI, {horizon.label}
                  </th>
                ))}
                <th className="table-cell text-right">Beat the market</th>
                <th className="table-cell text-right">Cases</th>
                <th className="table-cell">So far</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map((kind) => {
                const byHorizon = HORIZONS.map((horizon) => studies.find((row) => row.kind === kind && row.horizonDays === horizon.days));
                const longest = byHorizon[byHorizon.length - 1] ?? byHorizon[0];
                const verdict = longest ? studyVerdict(longest) : 'Too few cases yet';
                return (
                  <tr key={kind} className="row-hover">
                    <td className="table-cell">{KIND_LABELS[kind]}</td>
                    {byHorizon.map((row, index) => (
                      <td key={HORIZONS[index].days} className="table-cell text-right">
                        {row && row.cases > 0 ? formatPercent(row.medianExcessPct) : '-'}
                      </td>
                    ))}
                    <td className="table-cell text-right">{longest?.beatMarketPct != null ? `${formatNumber(longest.beatMarketPct, 0)}%` : '-'}</td>
                    <td className="table-cell text-right">{longest?.cases ?? 0}</td>
                    <td className={`table-cell text-sm ${verdictClass(verdict)}`}>{verdict}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function IdeasPage() {
  const { client } = await getCurrentUser();
  const [ideas, studies] = await Promise.all([loadIdeas(client), loadStudies(client)]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Ideas worth researching</h1>
        <p className="mt-1 text-sm muted">
          {IDEAS_NOTE} A stock needs at least {MIN_GOOD_SIGNS} different good signs, enough trading (about Rs{' '}
          {formatNumber(MIN_DAILY_TURNOVER_RS / 1e6, 0)} mn a day) and no pump-and-dump warning to appear.
        </p>
      </div>

      {ideas.length === 0 && <p className="card text-sm muted">No stock has enough good signs lined up right now. That is an answer too.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {ideas.map((idea) => (
          <section key={idea.stockId} className="card space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <Link href={`/stocks/${encodeURIComponent(idea.symbol)}`} className="font-semibold underline">
                  {idea.symbol}
                </Link>
                {idea.isHeld && <span className="ml-2 text-xs muted">you hold it</span>}
                <div className="text-xs muted">
                  {idea.name}
                  {idea.sector ? ` · ${idea.sector}` : ''}
                  {idea.price !== null ? ` · Rs ${formatNumber(idea.price)}` : ''}
                </div>
              </div>
              <span className="rounded-full tone-up px-2 py-0.5 text-xs font-semibold">score {idea.score}</span>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {idea.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            {idea.cautions.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-down">
                {idea.cautions.map((caution) => (
                  <li key={caution}>{caution}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2 text-sm">
              <Link href={`/risk?symbol=${encodeURIComponent(idea.symbol)}#check`} className="btn">
                Pre-trade check
              </Link>
              <Link href={`/compare?a=${encodeURIComponent(idea.symbol)}`} className="btn">
                Compare
              </Link>
            </div>
          </section>
        ))}
      </div>

      <EvidenceTable studies={studies} />
    </div>
  );
}
