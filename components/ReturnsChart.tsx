'use client';

// Chart: your % return vs the ASPI and T-bills over time, with a hover / touch tooltip.
import { useState } from 'react';
import { filterByRange, indexAtShare, pointerShare, RangeKey, rangeOptions, rebaseReturns } from '@/lib/ui/chart-range';
import { useElementWidth } from './useElementWidth';
import { axisDate, dateTickIndexes, niceScale, tickAnchor, tickCountFor, tickNumber } from './chartAxis';
import { ChartFill, ChartFullView, RangeChips, SeriesChips, useFullView } from './ChartFullView';

export interface ReturnsPoint {
  date: string;
  portfolioPct: number;
  aspiPct: number | null;
  tbillPct: number | null;
}

// Palette checked with the dataviz validator on the dark card (#111724): lightness band, colour-blind separation, contrast.
// The T-bill line is also dashed, so the three lines differ by more than colour.
const SERIES = [
  { key: 'portfolioPct', label: 'You', color: '#3b82f6', dash: undefined },
  { key: 'aspiPct', label: 'ASPI', color: '#d97706', dash: undefined },
  { key: 'tbillPct', label: 'T-bill', color: '#0d9488', dash: '6 4' },
] as const;

type SeriesKey = (typeof SERIES)[number]['key'];

// Other pages reuse the chart with their own names for the three lines (same colours and dash).
export type SeriesLabels = Partial<Record<SeriesKey, string>>;

const DEFAULT_WIDTH = 640; // until the real width is measured
const HEIGHT = 240;
const NARROW_WIDTH = 480; // phones: a slightly shorter chart
const NARROW_HEIGHT = 200;
const PAD_LEFT = 44;
const PAD_RIGHT = 56; // room for the end labels
const PAD_Y = 14;
const DATE_ROW = 6; // extra room under the plot for the dates (they also use the bottom padding)

function formatPct(value: number | null): string {
  if (value === null) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

function valuesOf(points: ReturnsPoint[], key: SeriesKey): (number | null)[] {
  return points.map((point) => point[key]);
}

// The three lines restated from the first day shown, so each starts at 0% at the start of the chosen range.
export function rebasePoints(points: ReturnsPoint[]): ReturnsPoint[] {
  const columns = Object.fromEntries(SERIES.map((series) => [series.key, rebaseReturns(valuesOf(points, series.key))])) as Record<SeriesKey, (number | null)[]>;
  return points.map((point, index) => ({ date: point.date, portfolioPct: columns.portfolioPct[index] ?? 0, aspiPct: columns.aspiPct[index], tbillPct: columns.tbillPct[index] }));
}

// One % axis for all three lines (they share the same unit and start at 0), crosshair tooltip on hover, and a full view
// with a time range (the lines start again at 0% at the start of the range) and the lines to show.
export default function ReturnsChart({
  points,
  labels = {},
  ariaLabel = 'Your return compared with the ASPI and T-bills',
  fullTitle,
}: {
  points: ReturnsPoint[];
  labels?: SeriesLabels;
  ariaLabel?: string;
  fullTitle?: string; // title of the full view (defaults to the chart's description)
}) {
  return (
    <ReturnsDrawing
      points={points}
      labels={labels}
      ariaLabel={ariaLabel}
      fullViewButton={points.length >= 2 ? <ReturnsFullView title={fullTitle ?? ariaLabel} points={points} labels={labels} ariaLabel={ariaLabel} /> : undefined}
    />
  );
}

function ReturnsFullView({ title, points, labels, ariaLabel }: { title: string; points: ReturnsPoint[]; labels: SeriesLabels; ariaLabel: string }) {
  const options = rangeOptions(points.map((point) => point.date));
  const [range, setRange] = useState<RangeKey>('All');
  const [hidden, setHidden] = useState<Partial<Record<SeriesKey, boolean>>>({});
  const chosen = options.includes(range) ? range : 'All';
  const inRange = filterByRange(points, (point) => point.date, chosen);
  const shown = chosen === 'All' ? inRange : rebasePoints(inRange);
  const available = SERIES.filter((series) => points.some((point) => point[series.key] !== null));
  return (
    <ChartFullView
      title={title}
      hint={chosen === 'All' ? 'Drag along the chart to read each day.' : 'Each line starts at 0% on the first day of the range. Drag along the chart to read each day.'}
      controls={
        <>
          <RangeChips options={options} value={chosen} onChange={setRange} />
          <SeriesChips
            series={available.map((series) => ({ key: series.key, label: labels[series.key] ?? series.label, color: series.color }))}
            shown={(key) => !hidden[key as SeriesKey]}
            onToggle={(key) => setHidden((current) => ({ ...current, [key]: !current[key as SeriesKey] }))}
          />
        </>
      }
    >
      <ReturnsDrawing points={shown} labels={labels} ariaLabel={ariaLabel} hidden={hidden} fill />
    </ChartFullView>
  );
}

function ReturnsDrawing({
  points,
  labels = {},
  ariaLabel,
  hidden = {},
  fill = false,
  fullViewButton,
}: {
  points: ReturnsPoint[];
  labels?: SeriesLabels;
  ariaLabel: string;
  hidden?: Partial<Record<SeriesKey, boolean>>;
  fill?: boolean; // in the full view: fill the height left under the legend
  fullViewButton?: React.ReactNode;
}) {
  if (!fill) return <ReturnsPlot points={points} labels={labels} ariaLabel={ariaLabel} hidden={hidden} fullViewButton={fullViewButton} />;
  return (
    <>
      <Legend points={points} labels={labels} hidden={hidden} />
      <ChartFill>{(height) => <ReturnsPlot points={points} labels={labels} ariaLabel={ariaLabel} hidden={hidden} fillHeight={height} noLegend />}</ChartFill>
    </>
  );
}

function shownSeriesOf(points: ReturnsPoint[], hidden: Partial<Record<SeriesKey, boolean>>) {
  return SERIES.filter((series) => !hidden[series.key] && points.some((point) => point[series.key] !== null));
}

function Legend({ points, labels, hidden, children }: { points: ReturnsPoint[]; labels: SeriesLabels; hidden: Partial<Record<SeriesKey, boolean>>; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs" aria-label="Legend">
      {shownSeriesOf(points, hidden).map((series) => (
        <span key={series.key} className="flex items-center gap-1.5">
          <svg width="18" height="6" aria-hidden="true">
            <line x1="0" y1="3" x2="18" y2="3" stroke={series.color} strokeWidth="2" strokeDasharray={series.dash} />
          </svg>
          {labels[series.key] ?? series.label}
        </span>
      ))}
      {children && <span className="ml-auto">{children}</span>}
    </div>
  );
}

function ReturnsPlot({
  points,
  labels = {},
  ariaLabel,
  hidden = {},
  fillHeight,
  noLegend = false,
  fullViewButton,
}: {
  points: ReturnsPoint[];
  labels?: SeriesLabels;
  ariaLabel: string;
  hidden?: Partial<Record<SeriesKey, boolean>>;
  fillHeight?: number;
  noLegend?: boolean;
  fullViewButton?: React.ReactNode;
}) {
  const fullView = useFullView();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  const height = fillHeight ?? (width < NARROW_WIDTH ? NARROW_HEIGHT : HEIGHT) + DATE_ROW;
  const plotBottom = height - DATE_ROW; // the dates sit under this line
  const labelOf = (key: SeriesKey, fallback: string) => labels[key] ?? fallback;
  if (points.length < 2) return <p className="text-sm muted">The chart appears after the next trading day&apos;s prices arrive.</p>;

  const allValues = shownSeriesOf(points, hidden).flatMap((series) => valuesOf(points, series.key)).filter((value): value is number => value !== null);
  // Round-number % scale that always includes 0 (e.g. -2%, 0%, 2%, 4%), about one label every 32px.
  const scale = niceScale(Math.min(0, ...allValues), Math.max(0, ...allValues), tickCountFor(plotBottom - PAD_Y * 2));
  const { low } = scale;
  const range = scale.high - scale.low || 1;
  const xFor = (index: number) => PAD_LEFT + (index / (points.length - 1)) * (width - PAD_LEFT - PAD_RIGHT);
  const yFor = (value: number) => plotBottom - PAD_Y - ((value - low) / range) * (plotBottom - PAD_Y * 2);
  const firstDate = points[0].date;
  const lastDate = points[points.length - 1].date;
  const dateIndexes = dateTickIndexes(points.length, width - PAD_LEFT - PAD_RIGHT);

  function linePoints(key: SeriesKey): string {
    return points
      .map((point, index) => (point[key] === null ? null : `${xFor(index)},${yFor(point[key] as number)}`))
      .filter(Boolean)
      .join(' ');
  }

  // The hover area covers exactly the plotted span, so the pointer's share of its width is the share of the dates.
  // Pointer events: works for the mouse, and a finger dragging along the chart on a phone.
  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const share = pointerShare(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), Boolean(fullView?.turned));
    setHoverIndex(indexAtShare(share, points.length));
  }

  const hovered = hoverIndex === null ? null : (points[hoverIndex] ?? null);
  const last = points[points.length - 1];
  // A line with no values at all (e.g. no T-bill rate set) is left out of the legend and tooltip too, and so is a line
  // turned off in the full view.
  const shownSeries = shownSeriesOf(points, hidden);

  return (
    <div className="space-y-2">
      {!noLegend && (
        <Legend points={points} labels={labels} hidden={hidden}>
          {fullViewButton}
        </Legend>
      )}
      <div ref={frameRef} className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} className="block" role="img" aria-label={ariaLabel}>
          {scale.ticks.map((value) => (
            <g key={value}>
              <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={yFor(value)} y2={yFor(value)} stroke="var(--line)" strokeWidth="1" />
              <text x={PAD_LEFT - 6} y={yFor(value) + 3} textAnchor="end" fontSize="10" fill="var(--muted)">
                {tickNumber(value, scale.step)}%
              </text>
            </g>
          ))}
          <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={yFor(0)} y2={yFor(0)} stroke="var(--muted)" strokeWidth="1" />
          {/* Date axis: evenly spaced dates under the plot, so the time span is always readable. */}
          {dateIndexes.map((index, position) => (
            <g key={`date-${index}`}>
              <line x1={xFor(index)} x2={xFor(index)} y1={plotBottom - PAD_Y + 2} y2={plotBottom - PAD_Y + 5} stroke="var(--muted)" strokeWidth="1" />
              <text x={xFor(index)} y={plotBottom - PAD_Y + 16} fontSize="10" fill="var(--muted)" textAnchor={tickAnchor(position, dateIndexes.length)}>
                {axisDate(points[index].date, firstDate, lastDate)}
              </text>
            </g>
          ))}
          {shownSeries.map((series) => (
            <polyline
              key={series.key}
              // The draw-in animation works by dashing the line, so a dashed line is shown as is.
              className={series.dash ? undefined : 'chart-line'}
              pathLength={series.dash ? undefined : 1}
              points={linePoints(series.key)}
              fill="none"
              stroke={series.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeDasharray={series.dash}
            />
          ))}
          {shownSeries.map((series) =>
            last[series.key] === null ? null : (
              <text key={series.key} x={width - PAD_RIGHT + 6} y={yFor(last[series.key] as number) + 3} fontSize="10" fill="var(--ink)">
                {labelOf(series.key, series.label)}
              </text>
            ),
          )}
          {hovered && hoverIndex !== null && (
            <g>
              <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={PAD_Y} y2={plotBottom - PAD_Y} stroke="var(--muted)" strokeWidth="1" />
              {shownSeries.map((series) =>
                hovered[series.key] === null ? null : (
                  <circle key={series.key} cx={xFor(hoverIndex)} cy={yFor(hovered[series.key] as number)} r="4" fill={series.color} stroke="var(--card)" strokeWidth="2" />
                ),
              )}
            </g>
          )}
          <rect
            x={PAD_LEFT}
            y={0}
            width={Math.max(1, width - PAD_LEFT - PAD_RIGHT)}
            height={height}
            fill="transparent"
            // pan-y: a sideways drag reads the chart, an up/down swipe still scrolls the page.
            style={{ touchAction: fullView ? 'none' : 'pan-y' }}
            onPointerDown={onMove}
            onPointerMove={onMove}
            onPointerLeave={() => setHoverIndex(null)}
          />
        </svg>
        {hovered && (
          <div className="card pointer-events-none absolute left-2 top-2 space-y-0.5 p-2 text-xs shadow-md">
            <div className="font-semibold">{hovered.date}</div>
            {shownSeries.map((series) => (
              <div key={series.key} className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: series.color }} />
                {labelOf(series.key, series.label)}: {formatPct(hovered[series.key])}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
