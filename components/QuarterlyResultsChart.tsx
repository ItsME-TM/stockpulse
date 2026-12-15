// Stock page chart: revenue and profit for each of the last quarters, next to the same quarter a year earlier.
import type { QuarterFigures } from '@/lib/fundamentals/quarters';
import { niceScale, rupeeTick } from './chartAxis';

// Dataviz palette slots 1 and 2 (dark steps), checked on the card. "Last year" is the second colour, not a faded
// first one, so the pair stays apart for colour-blind readers too; the order (last year left) never changes.
const NOW_COLOR = '#338ced';
const PRIOR_COLOR = '#e76624';

function rupeesShort(value: number | null): string {
  if (value === null) return '-';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}Rs ${(abs / 1e9).toFixed(1)} bn`;
  if (abs >= 1e6) return `${sign}Rs ${(abs / 1e6).toFixed(0)} mn`;
  if (abs >= 1e3) return `${sign}Rs ${(abs / 1e3).toFixed(0)}k`;
  return `${sign}Rs ${abs.toFixed(0)}`;
}

function change(now: number | null, prior: number | null): string {
  if (now === null || prior === null || prior === 0) return '';
  const pct = ((now - prior) / Math.abs(prior)) * 100;
  return ` (${pct > 0 ? '+' : ''}${pct.toFixed(0)}% vs a year earlier)`;
}

const PLOT_HEIGHT = 96; // px for the whole bar area (split above / below zero when there are losses)

function Metric({ title, quarters, nowOf, priorOf }: { title: string; quarters: QuarterFigures[]; nowOf: (q: QuarterFigures) => number | null; priorOf: (q: QuarterFigures) => number | null }) {
  const values = quarters.flatMap((quarter) => [nowOf(quarter), priorOf(quarter)]).filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  // Round-number rupee scale that always includes 0 (e.g. Rs 0, Rs 500 mn, Rs 1 bn).
  const scale = niceScale(Math.min(0, ...values), Math.max(0, ...values), 4);
  const { high, low } = scale;
  const span = high - low || 1;
  const biggest = Math.max(...scale.ticks.map(Math.abs));
  const topFor = (value: number) => ((high - value) / span) * PLOT_HEIGHT; // px from the top of the plot
  const abovePx = (high / span) * PLOT_HEIGHT;
  const belowPx = (-low / span) * PLOT_HEIGHT;
  const latest = quarters[quarters.length - 1];

  const bar = (value: number | null, color: string, label: string) => {
    const size = value === null ? 0 : Math.max(value === 0 ? 0 : 2, (Math.abs(value) / span) * PLOT_HEIGHT);
    return { value, color, label, size };
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-semibold">{title}</span>
        <span className="text-xs muted">
          Latest quarter {rupeesShort(nowOf(latest))}
          {change(nowOf(latest), priorOf(latest))}
        </span>
      </div>
      <div className="flex gap-2">
        <div className="relative flex min-w-0 flex-1 gap-2" role="img" aria-label={`${title} by quarter, this year and a year earlier, from ${rupeesShort(low)} to ${rupeesShort(high)}`}>
          {/* Grid lines at each round step, behind the bars (0 is drawn by the base line itself). */}
          {scale.ticks
            .filter((value) => value !== 0)
            .map((value) => (
              <div key={value} className="pointer-events-none absolute inset-x-0" style={{ top: topFor(value) + (value < 0 ? 1 : 0), height: 1, background: 'var(--line)' }} aria-hidden="true" />
            ))}
          {quarters.map((quarter) => {
            const bars = [bar(priorOf(quarter), PRIOR_COLOR, 'A year earlier'), bar(nowOf(quarter), NOW_COLOR, 'This year')];
            return (
              <div
                key={quarter.periodEnd}
                className="relative flex min-w-0 flex-1 flex-col items-center"
                title={`Quarter to ${quarter.label}: ${rupeesShort(nowOf(quarter))}, a year earlier ${rupeesShort(priorOf(quarter))}`}
              >
                <div className="flex w-full items-end justify-center gap-0.5" style={{ height: abovePx }}>
                  {bars.map((item) => (
                    <div key={item.label} className="w-1/2 max-w-[14px] rounded-t" style={{ height: item.value !== null && item.value > 0 ? item.size : 0, background: item.color }} />
                  ))}
                </div>
                <div className="w-full" style={{ height: 1, background: 'var(--muted)' }} />
                {belowPx > 0 && (
                  <div className="flex w-full items-start justify-center gap-0.5" style={{ height: belowPx }}>
                    {bars.map((item) => (
                      <div key={item.label} className="w-1/2 max-w-[14px] rounded-b" style={{ height: item.value !== null && item.value < 0 ? item.size : 0, background: item.color }} />
                    ))}
                  </div>
                )}
                <span className="mt-1 truncate text-[10px] muted">{quarter.label}</span>
              </div>
            );
          })}
        </div>
        {/* Value scale on the right: a label at each round step, level with its grid line. */}
        <div className="relative w-16 shrink-0 text-[10px] leading-none tabular-nums muted" style={{ height: abovePx + 1 + belowPx }} aria-hidden="true">
          {scale.ticks.map((value) => (
            <span key={value} className="absolute left-0 whitespace-nowrap" style={{ top: Math.min(abovePx + 1 + belowPx - 10, Math.max(0, topFor(value) + (value < 0 ? 1 : 0) - 5)) }}>
              {value === 0 ? '0' : rupeeTick(value, scale.step, biggest)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function QuarterlyResultsChart({ quarters }: { quarters: QuarterFigures[] }) {
  if (quarters.length < 2) return null;
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="font-semibold">Quarter by quarter</h2>
        <p className="text-xs muted">Each quarter on its own (worked out from the company&apos;s year-to-date reports), next to the same quarter a year earlier.</p>
      </div>
      <div className="flex flex-wrap gap-4 text-xs" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: PRIOR_COLOR }} /> A year earlier
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: NOW_COLOR }} /> This year
        </span>
      </div>
      <Metric title="Revenue" quarters={quarters} nowOf={(q) => q.revenue} priorOf={(q) => q.revenuePrior} />
      <Metric title="Profit (owners' share)" quarters={quarters} nowOf={(q) => q.profit} priorOf={(q) => q.profitPrior} />
    </section>
  );
}
