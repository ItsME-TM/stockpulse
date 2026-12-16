'use client';
// Stock page chart: revenue and profit for each of the last quarters, next to the same quarter a year earlier. The full
// view can show one measure, fewer quarters, and leave out the year-earlier bars.
import { useState } from 'react';
import type { QuarterFigures } from '@/lib/fundamentals/quarters';
import { niceScale, rupeeTick } from './chartAxis';
import { ChartFill, ChartFullView, ChoiceChips, FilterChip, FilterGroup } from './ChartFullView';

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
const PLOT_BIG = 160; // a taller full-view chart gets wider bars too
const METRIC_ROOM = 48; // a measure's title row, quarter names and gap, besides its bars

function Metric({
  title,
  quarters,
  nowOf,
  priorOf,
  plotHeight = PLOT_HEIGHT,
  showPrior = true,
}: {
  title: string;
  quarters: QuarterFigures[];
  nowOf: (q: QuarterFigures) => number | null;
  priorOf: (q: QuarterFigures) => number | null;
  plotHeight?: number;
  showPrior?: boolean;
}) {
  const values = quarters.flatMap((quarter) => [nowOf(quarter), showPrior ? priorOf(quarter) : null]).filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  // Round-number rupee scale that always includes 0 (e.g. Rs 0, Rs 500 mn, Rs 1 bn).
  const scale = niceScale(Math.min(0, ...values), Math.max(0, ...values), 4);
  const { high, low } = scale;
  const span = high - low || 1;
  const biggest = Math.max(...scale.ticks.map(Math.abs));
  const topFor = (value: number) => ((high - value) / span) * plotHeight; // px from the top of the plot
  const abovePx = (high / span) * plotHeight;
  const belowPx = (-low / span) * plotHeight;
  const latest = quarters[quarters.length - 1];

  const bar = (value: number | null, color: string, label: string) => {
    const size = value === null ? 0 : Math.max(value === 0 ? 0 : 2, (Math.abs(value) / span) * plotHeight);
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
            const bars = [...(showPrior ? [bar(priorOf(quarter), PRIOR_COLOR, 'A year earlier')] : []), bar(nowOf(quarter), NOW_COLOR, 'This year')];
            return (
              <div
                key={quarter.periodEnd}
                className="relative flex min-w-0 flex-1 flex-col items-center"
                title={`Quarter to ${quarter.label}: ${rupeesShort(nowOf(quarter))}, a year earlier ${rupeesShort(priorOf(quarter))}`}
              >
                <div className="flex w-full items-end justify-center gap-0.5" style={{ height: abovePx }}>
                  {bars.map((item) => (
                    <div key={item.label} className={`${showPrior ? 'w-1/2' : 'w-2/3'} ${plotHeight > PLOT_BIG ? 'max-w-[28px]' : 'max-w-[14px]'} rounded-t`} style={{ height: item.value !== null && item.value > 0 ? item.size : 0, background: item.color }} />
                  ))}
                </div>
                <div className="w-full" style={{ height: 1, background: 'var(--muted)' }} />
                {belowPx > 0 && (
                  <div className="flex w-full items-start justify-center gap-0.5" style={{ height: belowPx }}>
                    {bars.map((item) => (
                      <div key={item.label} className={`${showPrior ? 'w-1/2' : 'w-2/3'} ${plotHeight > PLOT_BIG ? 'max-w-[28px]' : 'max-w-[14px]'} rounded-b`} style={{ height: item.value !== null && item.value < 0 ? item.size : 0, background: item.color }} />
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

function Key({ showPrior = true }: { showPrior?: boolean }) {
  return (
    <div className="flex flex-wrap gap-4 text-xs" aria-hidden="true">
      {showPrior && (
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: PRIOR_COLOR }} /> A year earlier
        </span>
      )}
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: NOW_COLOR }} /> This year
      </span>
    </div>
  );
}

type Measure = 'both' | 'revenue' | 'profit';
type QuarterCount = '4' | '8' | 'all';

function QuarterlyFullView({ quarters }: { quarters: QuarterFigures[] }) {
  const [measure, setMeasure] = useState<Measure>('both');
  const [count, setCount] = useState<QuarterCount>('all');
  const [showPrior, setShowPrior] = useState(true);
  const counts: { key: QuarterCount; label: string }[] = [
    ...(quarters.length > 4 ? [{ key: '4' as const, label: 'Last 4' }] : []),
    ...(quarters.length > 8 ? [{ key: '8' as const, label: 'Last 8' }] : []),
    { key: 'all', label: `All ${quarters.length}` },
  ];
  const shown = count === 'all' ? quarters : quarters.slice(-Number(count));
  const metrics = measure === 'both' ? 2 : 1;
  return (
    <ChartFullView
      title="Quarter by quarter"
      controls={
        <>
          <ChoiceChips<Measure>
            label="Show"
            options={[
              { key: 'both', label: 'Revenue and profit' },
              { key: 'revenue', label: 'Revenue' },
              { key: 'profit', label: 'Profit' },
            ]}
            value={measure}
            onChange={setMeasure}
          />
          <ChoiceChips<QuarterCount> label="Quarters" options={counts} value={count} onChange={setCount} />
          <FilterGroup label="Compare">
            <FilterChip on={showPrior} color={PRIOR_COLOR} onClick={() => setShowPrior((on) => !on)}>
              A year earlier
            </FilterChip>
          </FilterGroup>
        </>
      }
    >
      <Key showPrior={showPrior} />
      <ChartFill>
        {(height) => {
          const plotHeight = Math.max(60, Math.floor((height - METRIC_ROOM * metrics - 16 * (metrics - 1)) / metrics));
          return (
            <div className="space-y-4">
              {measure !== 'profit' && <Metric title="Revenue" quarters={shown} nowOf={(q) => q.revenue} priorOf={(q) => q.revenuePrior} plotHeight={plotHeight} showPrior={showPrior} />}
              {measure !== 'revenue' && (
                <Metric title="Profit (owners' share)" quarters={shown} nowOf={(q) => q.profit} priorOf={(q) => q.profitPrior} plotHeight={plotHeight} showPrior={showPrior} />
              )}
            </div>
          );
        }}
      </ChartFill>
    </ChartFullView>
  );
}

export function QuarterlyResultsChart({ quarters }: { quarters: QuarterFigures[] }) {
  if (quarters.length < 2) return null;
  return (
    <section className="card space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Quarter by quarter</h2>
          <p className="text-xs muted">Each quarter on its own (worked out from the company&apos;s year-to-date reports), next to the same quarter a year earlier.</p>
        </div>
        <QuarterlyFullView quarters={quarters} />
      </div>
      <Key />
      <Metric title="Revenue" quarters={quarters} nowOf={(q) => q.revenue} priorOf={(q) => q.revenuePrior} />
      <Metric title="Profit (owners' share)" quarters={quarters} nowOf={(q) => q.profit} priorOf={(q) => q.profitPrior} />
    </section>
  );
}
