// Card: quality and red flags for one company, from its latest report (Piotroski F-score, Altman Z'', warnings).
// Each check shows what it compared, so it can be verified against the report.
import { AltmanZone, QualityReport, ScoreVerdict, VERDICT_LABELS, ZONE_LABELS } from '@/lib/quality/scores';

const VERDICT_TONES: Record<ScoreVerdict, string> = {
  strong: 'tone-up',
  average: 'tone-neutral',
  weak: 'tone-down',
  not_enough_data: 'tone-neutral',
};

const ZONE_TONES: Record<AltmanZone, string> = {
  safe: 'tone-up',
  grey: 'tone-warn',
  distress: 'tone-down',
};

function Chip({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs ${tone}`}>{children}</span>;
}

function testMark(passed: boolean | null): string {
  if (passed === null) return '–';
  return passed ? '✓' : '✗';
}

function testTone(passed: boolean | null): string {
  if (passed === null) return 'muted';
  return passed ? 'text-up' : 'text-down';
}

export function QualityCard({ report }: { report: QualityReport }) {
  const { piotroski, altman } = report;
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Quality and red flags</h2>
        <span className="text-xs muted">{report.periodEnd ? `From the report for the period to ${report.periodEnd}` : 'No report read yet'}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="stat-label">F-score (business getting stronger?)</div>
          {piotroski && piotroski.known > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-semibold tabular-nums">
                {piotroski.passed} / {piotroski.known}
              </span>
              <Chip tone={VERDICT_TONES[piotroski.verdict]}>{VERDICT_LABELS[piotroski.verdict]}</Chip>
            </div>
          ) : (
            <div className="text-sm muted">Not enough figures in the report yet.</div>
          )}
        </div>
        <div>
          <div className="stat-label">Altman Z (risk of financial distress)</div>
          {altman ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-semibold tabular-nums">{altman.z.toFixed(2)}</span>
              <Chip tone={ZONE_TONES[altman.zone]}>{ZONE_LABELS[altman.zone]}</Chip>
            </div>
          ) : (
            <div className="text-sm muted">{report.altmanNote}</div>
          )}
        </div>
      </div>

      {report.flags.length > 0 ? (
        <ul className="space-y-1.5 text-sm">
          {report.flags.map((flag) => (
            <li key={flag.code} className="flex items-start gap-2">
              <Chip tone={flag.severity === 'warn' ? 'tone-warn' : 'tone-neutral'}>{flag.severity === 'warn' ? 'Red flag' : 'Note'}</Chip>
              <span className="min-w-0 flex-1">{flag.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm muted">No red flags in the figures on file.</p>
      )}

      {piotroski && piotroski.known > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer muted">The nine F-score checks</summary>
          <ul className="mt-2 space-y-1">
            {piotroski.tests.map((test) => (
              <li key={test.label} className="flex flex-wrap gap-x-2">
                <span className={`w-4 font-semibold ${testTone(test.passed)}`}>{testMark(test.passed)}</span>
                <span>{test.label}</span>
                <span className="muted">{test.detail ?? 'not printed in the report'}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="text-xs muted">
        Worked out from the company&apos;s own reported numbers (this year so far vs the same period last year; balance sheet vs the last
        year end). They describe the business, not where the share price goes next.
      </p>
    </section>
  );
}
