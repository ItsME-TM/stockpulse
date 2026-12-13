'use client';

// Dashboard master chart: ASPI, S&P SL20 and your holdings as % change over the chosen range (so all three share one
// scale), with optional ASPI turnover bars underneath. Filters: time range and which lines to show.
import { useState } from 'react';
import { OverviewDay, OverviewSeriesKey, rebaseWindow, shortDate } from '@/lib/market/overview';
import { TimeChart, TimePanel, TimePoint } from './TimeChart';

const RANGES = [
  { label: '1M', days: 21 },
  { label: '3M', days: 63 },
  { label: '6M', days: 126 },
  { label: '1Y', days: 250 },
] as const;

// Same validated colours as the returns chart (You / ASPI / dashed third line), so the app reads as one system.
const LINES: { key: OverviewSeriesKey; label: string; color: string; dash?: string }[] = [
  { key: 'holdings', label: 'Your holdings', color: '#3b82f6' },
  { key: 'aspi', label: 'ASPI', color: '#d97706' },
  { key: 'sl20', label: 'S&P SL20', color: '#0d9488', dash: '6 4' },
];
const TURNOVER_COLOR = '#64748b';

function Toggle({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: React.ReactNode; color?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`btn !min-h-0 !gap-1.5 !rounded-lg !px-2.5 !py-1 text-xs ${on ? '' : 'opacity-50'}`}
      style={on ? { borderColor: color ?? 'var(--accent)' } : undefined}
    >
      {color && <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden="true" />}
      {children}
    </button>
  );
}

export function MarketOverviewChart({ days }: { days: OverviewDay[] }) {
  const [rangeDays, setRangeDays] = useState<number>(RANGES[1].days);
  const hasHoldings = days.some((day) => day.holdings !== null);
  const hasTurnover = days.some((day) => day.turnover !== null && day.turnover > 0);
  const [shown, setShown] = useState<Record<OverviewSeriesKey | 'turnover', boolean>>({ holdings: true, aspi: true, sl20: true, turnover: false });

  const { points, changes } = rebaseWindow(days, rangeDays);
  const lines = LINES.filter((line) => shown[line.key] && (line.key !== 'holdings' || hasHoldings));
  const panels: TimePanel[] = [];
  if (lines.length > 0) {
    panels.push({
      title: points.length > 0 ? `% change since ${shortDate(points[0].date, true)}` : '% change',
      kind: 'lines',
      format: 'pctSigned',
      height: 170,
      zeroLine: true,
      series: lines.map(({ key, label, color, dash }) => ({ key, label, color, dash })),
    });
  }
  if (shown.turnover && hasTurnover) {
    panels.push({ title: 'ASPI turnover', kind: 'bars', format: 'rupeesShort', height: 60, series: [{ key: 'turnover', label: 'Turnover', color: TURNOVER_COLOR }] });
  }

  const toggle = (key: OverviewSeriesKey | 'turnover') => setShown((current) => ({ ...current, [key]: !current[key] }));

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Market overview</h2>
        <div className="flex gap-1" role="group" aria-label="Time range">
          {RANGES.map((range) => (
            <Toggle key={range.label} on={rangeDays === range.days} onClick={() => setRangeDays(range.days)}>
              {range.label}
            </Toggle>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {LINES.filter((line) => line.key !== 'holdings' || hasHoldings).map((line) => {
          const change = changes[line.key];
          return (
            <span key={line.key}>
              <span className="muted">{line.label}</span>{' '}
              <span className={change === null ? 'muted' : change >= 0 ? 'text-up' : 'text-down'}>
                {change === null ? '-' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`}
              </span>
            </span>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lines to show">
        {LINES.filter((line) => line.key !== 'holdings' || hasHoldings).map((line) => (
          <Toggle key={line.key} on={shown[line.key]} onClick={() => toggle(line.key)} color={line.color}>
            {line.label}
          </Toggle>
        ))}
        {hasTurnover && (
          <Toggle on={shown.turnover} onClick={() => toggle('turnover')} color={TURNOVER_COLOR}>
            Turnover
          </Toggle>
        )}
      </div>

      {panels.length === 0 ? (
        <p className="text-sm muted">Pick at least one line to show.</p>
      ) : (
        <TimeChart points={points as unknown as TimePoint[]} panels={panels} ariaLabel="Market overview chart" />
      )}
      {hasHoldings && <p className="text-xs muted">Your holdings line is what your current shares were worth on each day.</p>}
    </section>
  );
}
