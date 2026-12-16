'use client';

// A date chart made of stacked panels that share one date axis and one crosshair. Each panel has its own scale, so two
// measures with different units never share an axis (they sit one above the other instead).
// Used for foreign flow, market breadth and big-holder history.
import { useState } from 'react';
import { filterByRange, indexAtShare, pointerShare, RangeKey, rangeOptions, runningTotal, scaleHeights } from '@/lib/ui/chart-range';
import { useElementWidth } from './useElementWidth';
import { axisDate, dateTickIndexes, niceScale, rupeeTick, tickAnchor, tickCountFor, tickNumber } from './chartAxis';
import { ChartFill, ChartFullView, ChartToolbar, RangeChips, SeriesChips, useFullView } from './ChartFullView';

export type ValueFormat = 'rupeesShort' | 'pct' | 'pctSigned' | 'number' | 'integer';

export interface TimeSeries {
  key: string;
  label: string;
  color: string;
  dash?: string;
  // A running total of another series (e.g. foreign net buying), worked out again from the first day shown when the
  // full view narrows the range.
  runningTotalOf?: string;
}

export interface TimePanel {
  title: string;
  kind: 'lines' | 'bars';
  series: TimeSeries[];
  format: ValueFormat;
  height?: number;
  zeroLine?: boolean; // draw and always include 0
  // Bars only: colour by sign (above / below zero) instead of the series colour.
  signColors?: { positive: string; negative: string; positiveLabel: string; negativeLabel: string };
  range?: [number, number]; // fixed scale, e.g. [0, 100] for a share
}

export type TimePoint = { date: string } & Record<string, number | string | null>;

const DEFAULT_WIDTH = 640;
const PAD_LEFT = 8;
const PAD_RIGHT = 56;
const PANEL_GAP = 26; // room for the next panel's title

export function formatValue(value: number | null, format: ValueFormat): string {
  if (value === null || !Number.isFinite(value)) return '-';
  switch (format) {
    case 'rupeesShort': {
      const abs = Math.abs(value);
      const sign = value < 0 ? '-' : '';
      if (abs >= 1e9) return `${sign}Rs ${(abs / 1e9).toFixed(1)} bn`;
      if (abs >= 1e6) return `${sign}Rs ${(abs / 1e6).toFixed(0)} mn`;
      if (abs >= 1e3) return `${sign}Rs ${(abs / 1e3).toFixed(0)}k`;
      return `${sign}Rs ${abs.toFixed(0)}`;
    }
    case 'pct':
      return `${value.toFixed(1)}%`;
    case 'pctSigned':
      return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
    case 'integer':
      return Math.round(value).toLocaleString('en-US');
    default:
      return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
}

// A label on a panel's value scale: like formatValue, but with exactly the decimals the round step needs.
export function formatTick(value: number, format: ValueFormat, step: number, biggest: number): string {
  switch (format) {
    case 'rupeesShort':
      return rupeeTick(value, step, biggest);
    case 'pct':
      return `${tickNumber(value, step)}%`;
    case 'pctSigned':
      return `${value > 0 ? '+' : ''}${tickNumber(value, step)}%`;
    default:
      return tickNumber(value, step);
  }
}

function numberAt(point: TimePoint, key: string): number | null {
  const value = point[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// fullTitle: adds a Full view button above the chart, with a time range and the lines to show.
export function TimeChart({ points, panels, ariaLabel, fullTitle }: { points: TimePoint[]; panels: TimePanel[]; ariaLabel: string; fullTitle?: string }) {
  if (!fullTitle || points.length < 2) return <TimePlot points={points} panels={panels} ariaLabel={ariaLabel} />;
  return (
    <div className="space-y-1">
      <ChartToolbar>
        <TimeFullView title={fullTitle} points={points} panels={panels} ariaLabel={ariaLabel} />
      </ChartToolbar>
      <TimePlot points={points} panels={panels} ariaLabel={ariaLabel} />
    </div>
  );
}

// Points from the start of a range, with running totals counted again from that start.
export function pointsInRange(points: TimePoint[], panels: TimePanel[], range: RangeKey): TimePoint[] {
  const kept = filterByRange(points, (point) => String(point.date), range);
  if (range === 'All') return kept;
  const totals = panels.flatMap((panel) => panel.series).filter((series) => series.runningTotalOf);
  if (totals.length === 0) return kept;
  const copies = kept.map((point) => ({ ...point }));
  for (const series of totals) {
    const summed = runningTotal(copies.map((point) => numberAt(point, series.runningTotalOf as string)));
    copies.forEach((point, index) => {
      point[series.key] = summed[index];
    });
  }
  return copies;
}

// Panels with only the lines left on; a panel with none left on is dropped.
export function panelsShown(panels: TimePanel[], hidden: Record<string, boolean>): TimePanel[] {
  return panels
    .map((panel) => ({ ...panel, series: panel.series.filter((series) => !hidden[`${panel.title}|${series.key}`]) }))
    .filter((panel) => panel.series.length > 0);
}

function TimeFullView({ title, points, panels, ariaLabel }: { title: string; points: TimePoint[]; panels: TimePanel[]; ariaLabel: string }) {
  const options = rangeOptions(points.map((point) => String(point.date)));
  const [range, setRange] = useState<RangeKey>('All');
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const chosen = options.includes(range) ? range : 'All';
  const shownPanels = panelsShown(panels, hidden);
  const shownPoints = pointsInRange(points, panels, chosen);
  const chips = panels.flatMap((panel) =>
    panel.series.map((series) => ({ key: `${panel.title}|${series.key}`, label: series.label, color: series.color })),
  );
  return (
    <ChartFullView
      title={title}
      hint="Drag along the chart to read each day."
      controls={
        <>
          <RangeChips options={options} value={chosen} onChange={setRange} />
          <SeriesChips series={chips} shown={(key) => !hidden[key]} onToggle={(key) => setHidden((current) => ({ ...current, [key]: !current[key] }))} />
        </>
      }
    >
      <TimeLegend panels={shownPanels} />
      <ChartFill>{(height) => <TimePlot points={shownPoints} panels={shownPanels} ariaLabel={ariaLabel} fillHeight={height} />}</ChartFill>
    </ChartFullView>
  );
}

// fillHeight: draw at this total height (the full view), sharing it between the panels in their usual proportions.
export function TimePlot({ points, panels, ariaLabel, fillHeight }: { points: TimePoint[]; panels: TimePanel[]; ariaLabel: string; fillHeight?: number }) {
  const fullView = useFullView();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  if (points.length < 2) return <p className="text-sm muted">Not enough history yet.</p>;
  const usualHeights = panels.map((panel) => panel.height ?? 120);
  // Room the chart needs besides the panels: the first title, the gaps (with the next titles) and the date axis.
  const heights = fillHeight ? scaleHeights(usualHeights, fillHeight - (38 + PANEL_GAP * (panels.length - 1))) : usualHeights;

  const plotWidth = Math.max(1, width - PAD_LEFT - PAD_RIGHT);
  const step = plotWidth / (points.length - 1);
  const barWidth = Math.max(1, Math.min(14, step - 2));
  // Bars sit inside the plot, so the first and last get half a bar of room.
  const xFor = (index: number) => PAD_LEFT + barWidth / 2 + index * ((plotWidth - barWidth) / (points.length - 1));

  let top = 16;
  const layout = panels.map((panel, panelIndex) => {
    const height = heights[panelIndex];
    const values = points.flatMap((point) => panel.series.map((series) => numberAt(point, series.key))).filter((value): value is number => value !== null);
    let low = panel.range ? panel.range[0] : Math.min(...values);
    let high = panel.range ? panel.range[1] : Math.max(...values);
    if (panel.zeroLine || panel.kind === 'bars') {
      low = Math.min(0, low);
      high = Math.max(0, high);
    }
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
      low = 0;
      high = 1;
    }
    // Round-number scale, about one label every 28px; a fixed range (e.g. 0 to 100%) keeps its ends and gets round ticks inside.
    const scale = niceScale(low, high, tickCountFor(height, 28), Boolean(panel.range));
    low = scale.low;
    high = scale.high;
    const range = high - low || 1;
    const panelTop = top;
    const yFor = (value: number) => panelTop + height - ((value - low) / range) * height;
    top += height + PANEL_GAP;
    return { panel, height, top: panelTop, low, high, yFor, scale };
  });
  const axisY = top - PANEL_GAP + 4; // just under the last panel
  const totalHeight = axisY + 18;
  const firstDate = String(points[0].date);
  const lastDate = String(points[points.length - 1].date);
  const dateIndexes = dateTickIndexes(points.length, plotWidth);

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const share = pointerShare(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), Boolean(fullView?.turned));
    setHoverIndex(indexAtShare(share, points.length));
  }
  const hovered = hoverIndex === null ? null : (points[hoverIndex] ?? null);

  return (
    <div ref={frameRef} className="relative">
      <svg viewBox={`0 0 ${width} ${totalHeight}`} width="100%" height={totalHeight} className="block" role="img" aria-label={ariaLabel}>
        {layout.map(({ panel, top: panelTop, yFor, scale }) => {
          const ticks = scale.ticks;
          const biggest = Math.max(...ticks.map(Math.abs));
          return (
            <g key={panel.title}>
              <text x={PAD_LEFT} y={panelTop - 5} fontSize="11" fill="var(--muted)">
                {panel.title}
              </text>
              {ticks.map((value) => (
                <g key={value}>
                  <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={yFor(value)} y2={yFor(value)} stroke={value === 0 ? 'var(--muted)' : 'var(--line)'} strokeWidth="1" />
                  <text x={width - PAD_RIGHT + 6} y={yFor(value) + 3} fontSize="10" fill="var(--muted)">
                    {formatTick(value, panel.format, scale.step, biggest)}
                  </text>
                </g>
              ))}
              {panel.kind === 'bars' &&
                panel.series.map((series) =>
                  points.map((point, index) => {
                    const value = numberAt(point, series.key);
                    if (value === null || value === 0) return null;
                    const color = panel.signColors ? (value >= 0 ? panel.signColors.positive : panel.signColors.negative) : series.color;
                    const y = Math.min(yFor(value), yFor(0));
                    return (
                      <rect
                        key={`${series.key}-${point.date}`}
                        x={xFor(index) - barWidth / 2}
                        y={y}
                        width={barWidth}
                        height={Math.max(1, Math.abs(yFor(value) - yFor(0)))}
                        rx={Math.min(2, barWidth / 2)}
                        fill={color}
                        opacity={hoverIndex === null || hoverIndex === index ? 1 : 0.55}
                      />
                    );
                  }),
                )}
              {panel.kind === 'lines' &&
                panel.series.map((series) => {
                  // Gaps in the data break the line rather than drawing across them.
                  const runs: string[][] = [[]];
                  points.forEach((point, index) => {
                    const value = numberAt(point, series.key);
                    if (value === null) {
                      if (runs[runs.length - 1].length > 0) runs.push([]);
                    } else runs[runs.length - 1].push(`${xFor(index).toFixed(1)},${yFor(value).toFixed(1)}`);
                  });
                  return runs
                    .filter((run) => run.length > 0)
                    .map((run, runIndex) =>
                      run.length === 1 ? (
                        <circle key={`${series.key}-${runIndex}`} cx={run[0].split(',')[0]} cy={run[0].split(',')[1]} r="3" fill={series.color} />
                      ) : (
                        <polyline key={`${series.key}-${runIndex}`} points={run.join(' ')} fill="none" stroke={series.color} strokeWidth="2" strokeDasharray={series.dash} strokeLinejoin="round" />
                      ),
                    );
                })}
              {hovered &&
                hoverIndex !== null &&
                panel.kind === 'lines' &&
                panel.series.map((series) => {
                  const value = numberAt(hovered, series.key);
                  return value === null ? null : <circle key={series.key} cx={xFor(hoverIndex)} cy={yFor(value)} r="4" fill={series.color} stroke="var(--card)" strokeWidth="2" />;
                })}
            </g>
          );
        })}
        {/* Date axis under the last panel: evenly spaced dates with a small tick each, so the time span is always readable. */}
        <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={axisY} y2={axisY} stroke="var(--line)" strokeWidth="1" />
        {dateIndexes.map((index, position) => {
          const anchor = tickAnchor(position, dateIndexes.length);
          const labelX = anchor === 'start' ? PAD_LEFT : anchor === 'end' ? width - PAD_RIGHT : xFor(index);
          return (
            <g key={index}>
              <line x1={xFor(index)} x2={xFor(index)} y1={axisY} y2={axisY + 3} stroke="var(--muted)" strokeWidth="1" />
              <text x={labelX} y={totalHeight - 3} fontSize="10" fill="var(--muted)" textAnchor={anchor}>
                {axisDate(String(points[index].date), firstDate, lastDate)}
              </text>
            </g>
          );
        })}
        {hovered && hoverIndex !== null && <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={10} y2={axisY} stroke="var(--muted)" strokeWidth="1" />}
        <rect
          x={PAD_LEFT}
          y={0}
          width={plotWidth}
          height={totalHeight}
          fill="transparent"
          style={{ touchAction: fullView ? 'none' : 'pan-y' }}
          onPointerDown={onMove}
          onPointerMove={onMove}
          onPointerLeave={() => setHoverIndex(null)}
        />
      </svg>
      {hovered && hoverIndex !== null && (
        <div
          className="card pointer-events-none absolute top-6 space-y-0.5 p-2 text-xs shadow-md"
          style={xFor(hoverIndex) < width / 2 ? { right: PAD_RIGHT + 4 } : { left: 8 }}
        >
          <div className="font-semibold">{String(hovered.date)}</div>
          {panels.flatMap((panel) =>
            panel.series.map((series) => {
              const value = numberAt(hovered, series.key);
              const color = panel.signColors && value !== null ? (value >= 0 ? panel.signColors.positive : panel.signColors.negative) : series.color;
              const label = panel.signColors && value !== null ? (value >= 0 ? panel.signColors.positiveLabel : panel.signColors.negativeLabel) : series.label;
              return (
                <div key={`${panel.title}-${series.key}`} className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
                  {label}: {formatValue(panel.signColors && value !== null ? Math.abs(value) : value, panel.format)}
                </div>
              );
            }),
          )}
        </div>
      )}
    </div>
  );
}

// Legend row for a TimeChart: one entry per series (and the sign colours for bar panels).
export function TimeLegend({ panels }: { panels: TimePanel[] }) {
  const items = panels.flatMap((panel) =>
    panel.signColors
      ? [
          { key: `${panel.title}-pos`, label: panel.signColors.positiveLabel, color: panel.signColors.positive, dash: undefined, box: true },
          { key: `${panel.title}-neg`, label: panel.signColors.negativeLabel, color: panel.signColors.negative, dash: undefined, box: true },
        ]
      : panel.series.map((series) => ({ key: `${panel.title}-${series.key}`, label: series.label, color: series.color, dash: series.dash, box: panel.kind === 'bars' })),
  );
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Legend">
      {items.map((item) => (
        <span key={item.key} className="flex items-center gap-1.5">
          {item.box ? (
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} aria-hidden="true" />
          ) : (
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="18" y2="3" stroke={item.color} strokeWidth="2" strokeDasharray={item.dash} />
            </svg>
          )}
          {item.label}
        </span>
      ))}
    </div>
  );
}
