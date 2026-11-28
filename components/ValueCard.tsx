// Card (stock page): is this share worth more than a T-bill? Earnings and dividend yield vs your T-bill rate, and the
// Graham number. Same look as the Market page's "Is the market cheap?" card.
import Link from 'next/link';
import { formatNumber } from '@/lib/db/queries';
import { StockValue, VALUE_LEVEL_LABELS, ValueLevel } from '@/lib/fundamentals/value';

const LEVEL_STYLES: Record<ValueLevel, string> = {
  better_than_tbill: 'tone-up',
  about_the_same: 'tone-neutral',
  worse_than_tbill: 'tone-down',
  unknown: 'tone-neutral',
};

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="stat-label">{label}</div>
      <div className="stat-value !text-lg">{value}</div>
    </div>
  );
}

function pct(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}%`;
}

function points(value: number | null): string {
  if (value === null) return '-';
  const sign = value >= 0 ? '+' : '';
  return `${sign}${formatNumber(value, 1)} pts`;
}

export function ValueCard({ value }: { value: StockValue }) {
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Worth more than a T-bill?</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LEVEL_STYLES[value.level]}`}>{VALUE_LEVEL_LABELS[value.level]}</span>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure label="Earnings yield" value={pct(value.earningsYieldPct)} />
        <Figure label={value.tbillPct === null ? 'vs T-bill' : `vs T-bill (${formatNumber(value.tbillPct, 1)}%)`} value={points(value.premiumPts)} />
        <Figure label="Dividend yield" value={pct(value.dividendYieldPct)} />
        <Figure label="Graham number" value={value.grahamNumber === null ? '-' : `Rs ${formatNumber(value.grahamNumber)}`} />
      </div>
      {value.sentences.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {value.sentences.map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm muted">No earnings or book value on file for this stock yet.</p>
      )}
      <p className="text-xs muted">
        From the last 12 months of profit and the latest book value. A rough guide, not a price target: growth, debt and how steady the profit is
        matter too.
        {value.tbillPct === null && (
          <>
            {' '}
            Set your T-bill rate on the{' '}
            <Link href="/performance" className="underline">
              Performance
            </Link>{' '}
            page to compare.
          </>
        )}
      </p>
    </section>
  );
}
