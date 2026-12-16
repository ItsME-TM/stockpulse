'use client';

// Line chart of closing prices, with optional coloured dots where signals were given, and a full view with filters.
import { useId, useState } from 'react';
import { filterByRange, indexAtShare, pointerShare, RangeKey, rangeOptions } from '@/lib/ui/chart-range';
import { useElementWidth } from './useElementWidth';
import { axisDate, axisNumber, dateTickIndexes, niceScale, tickAnchor, tickCountFor, tickNumber } from './chartAxis';
import { ChartFill, ChartFullView, ChartToolbar, ChoiceChips, FilterChip, FilterGroup, RangeChips, useFullView } from './ChartFullView';

interface PricePoint {
  date: string;
  close: number;
}

interface SignalMarker {
  date: string;
  signal: string;
}

const DEFAULT_WIDTH = 600; // until the real width is measured
const HEIGHT = 208;
const COMPACT_HEIGHT = 56;
const NARROW_WIDTH = 480; // phones: a slightly shorter chart
const NARROW_HEIGHT = 176;
const PADDING = 8;
const DATE_ROW = 16; // room under the plot for the dates
const AXIS_WIDTH = 56; // room on the right for the price labels
const COMPACT_AXIS_WIDTH = 48;
const LINE_COLOR = '#5b9dff'; // the accent blue
const MARKER_COLORS: Record<string, string> = {
  STRONG_BUY: '#2f6fe6',
  BUY: '#5b9dff',
  HOLD: '#6b7689',
  SELL: '#f59e4b',
  STRONG_SELL: '#c2530f',
};
const SIGNAL_LABELS: Record<string, string> = { STRONG_BUY: 'Strong buy', BUY: 'Buy', HOLD: 'Hold', SELL: 'Sell', STRONG_SELL: 'Strong sell' };

// Dependency-free SVG line chart with optional signal markers. Drawn at the real pixel width, so the line fills the card
// and the dots stay round on any screen. Every size shows its dates underneath and its price scale on the right, so the
// reader sees the time span and the values, not only the shape. compact: the small cards (dashboard, World prices).
// fullTitle: adds a Full view button; the full view has a time range, price or % change, and the signal dots on or off.
export function PriceChart({
  points,
  markers = [],
  compact = false,
  valueLabel,
  fullTitle,
}: {
  points: PricePoint[];
  markers?: SignalMarker[];
  compact?: boolean;
  valueLabel?: string; // what the numbers are, for screen readers (e.g. "USD per barrel")
  fullTitle?: string;
}) {
  const chart = <PriceDrawing points={points} markers={markers} compact={compact} valueLabel={valueLabel} />;
  if (!fullTitle || points.length < 2) return chart;
  return (
    <div className="space-y-1">
      <ChartToolbar>
        <PriceFullView title={fullTitle} points={points} markers={markers} valueLabel={valueLabel} />
      </ChartToolbar>
      {chart}
    </div>
  );
}

type PriceMode = 'price' | 'pct';

function PriceFullView({ title, points, markers, valueLabel }: { title: string; points: PricePoint[]; markers: SignalMarker[]; valueLabel?: string }) {
  const options = rangeOptions(points.map((point) => point.date));
  const [range, setRange] = useState<RangeKey>('All');
  const [mode, setMode] = useState<PriceMode>('price');
  const [showSignals, setShowSignals] = useState(true);
  const shown = filterByRange(points, (point) => point.date, options.includes(range) ? range : 'All');
  return (
    <ChartFullView
      title={title}
      hint="Drag along the chart to read each day."
      controls={
        <>
          <RangeChips options={options} value={range} onChange={setRange} />
          <ChoiceChips<PriceMode>
            label="As"
            options={[
              { key: 'price', label: 'Price' },
              { key: 'pct', label: '% change' },
            ]}
            value={mode}
            onChange={setMode}
          />
          {markers.length > 0 && (
            <FilterGroup label="Signals">
              <FilterChip on={showSignals} onClick={() => setShowSignals((on) => !on)}>
                Signal dots
              </FilterChip>
            </FilterGroup>
          )}
        </>
      }
    >
      <ChartFill>
        {(height) => <PriceDrawing points={shown} markers={showSignals ? markers : []} valueLabel={valueLabel} fillHeight={height} percent={mode === 'pct'} />}
      </ChartFill>
    </ChartFullView>
  );
}

// The chart itself. fillHeight: draw at this total height (the full view) and read the day under a finger.
// percent: show % change since the first day shown instead of the price.
function PriceDrawing({
  points,
  markers = [],
  compact = false,
  valueLabel,
  fillHeight,
  percent = false,
}: {
  points: PricePoint[];
  markers?: SignalMarker[];
  compact?: boolean;
  valueLabel?: string;
  fillHeight?: number;
  percent?: boolean;
}) {
  const fullView = useFullView();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  const fillId = `price-fill-${useId().replace(/:/g, '')}`; // unique per chart: several can be on one page
  if (points.length < 2) return <p className="text-sm muted">Not enough price history yet.</p>;
  let plotHeight = HEIGHT;
  if (width < NARROW_WIDTH) plotHeight = NARROW_HEIGHT;
  if (compact) plotHeight = COMPACT_HEIGHT;
  if (fillHeight) plotHeight = Math.max(80, fillHeight - DATE_ROW - 4);
  const interactive = Boolean(fillHeight);
  const base = points[0].close;
  const valueOf = (point: PricePoint) => (percent && base ? (point.close / base - 1) * 100 : point.close);
  const suffix = percent ? '%' : '';
  const height = plotHeight + DATE_ROW;
  const axisWidth = compact ? COMPACT_AXIS_WIDTH : AXIS_WIDTH;
  const plotRight = width - axisWidth;

  const closes = points.map(valueOf);
  const dataLow = Math.min(...closes);
  const dataHigh = Math.max(...closes);
  // Round-number scale (e.g. 140, 150, 160), one label about every 32px. The small cards keep the line filling the card
  // and put 2 or 3 round values inside its range.
  const scale = niceScale(dataLow, dataHigh, compact ? 3 : tickCountFor(plotHeight - PADDING * 2), compact);
  const { low, high } = scale;
  const range = high - low || 1;
  const xFor = (index: number) => PADDING + (index / (points.length - 1)) * (plotRight - PADDING * 2);
  const yFor = (value: number) => plotHeight - PADDING - ((value - low) / range) * (plotHeight - PADDING * 2);

  const linePoints = points.map((point, index) => `${xFor(index)},${yFor(valueOf(point))}`).join(' ');
  // The same line closed along the bottom edge, filled with a fading tint.
  const areaPoints = `${xFor(0)},${plotHeight} ${linePoints} ${xFor(points.length - 1)},${plotHeight}`;
  const indexByDate = new Map(points.map((point, index) => [point.date, index]));
  const first = points[0].date;
  const last = points[points.length - 1].date;
  const dateIndexes = dateTickIndexes(points.length, plotRight - PADDING);
  const summary = `${valueLabel ? `${valueLabel}${percent ? ', % change' : ''}, ` : ''}from ${axisDate(first, first, last)} to ${axisDate(last, first, last)}, between ${axisNumber(dataLow, dataHigh - dataLow)}${suffix} and ${axisNumber(dataHigh, dataHigh - dataLow)}${suffix}`;
  const hovered = hoverIndex === null ? null : points[hoverIndex];
  const hoveredSignal = hovered ? markers.find((marker) => marker.date === hovered.date) : undefined;

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const share = pointerShare(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), Boolean(fullView?.turned));
    setHoverIndex(indexAtShare(share, points.length));
  }

  return (
    <div ref={frameRef} className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} className="block" role="img" aria-label={`Price chart, ${summary}`}>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={LINE_COLOR} stopOpacity={0.28} />
            <stop offset="100%" stopColor={LINE_COLOR} stopOpacity={0} />
          </linearGradient>
        </defs>
        {scale.ticks.map((value) => (
          <g key={value}>
            <line x1={PADDING} x2={plotRight} y1={yFor(value)} y2={yFor(value)} stroke="var(--line)" strokeWidth="1" />
            <text x={plotRight + 6} y={yFor(value) + 3} fontSize="10" fill="var(--muted)">
              {tickNumber(value, scale.step)}
              {suffix}
            </text>
          </g>
        ))}
        <polygon className="fade-in" points={areaPoints} fill={`url(#${fillId})`} />
        <polyline className="chart-line" pathLength={1} points={linePoints} fill="none" stroke={LINE_COLOR} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {!compact &&
          markers.map((marker) => {
            const index = indexByDate.get(marker.date);
            if (index === undefined) return null;
            return (
              <circle key={marker.date} className="chart-marker" cx={xFor(index)} cy={yFor(valueOf(points[index]))} r={5} fill={MARKER_COLORS[marker.signal] ?? '#6b7689'} stroke="var(--card)" strokeWidth={2}>
                <title>{`${marker.date}: ${marker.signal}`}</title>
              </circle>
            );
          })}
        <line x1={PADDING} x2={plotRight} y1={plotHeight} y2={plotHeight} stroke="var(--line)" strokeWidth="1" />
        {dateIndexes.map((index, position) => (
          <g key={index}>
            <line x1={xFor(index)} x2={xFor(index)} y1={plotHeight} y2={plotHeight + 3} stroke="var(--muted)" strokeWidth="1" />
            <text x={xFor(index)} y={height - 2} fontSize="10" fill="var(--muted)" textAnchor={tickAnchor(position, dateIndexes.length)}>
              {axisDate(points[index].date, first, last)}
            </text>
          </g>
        ))}
        {hovered && hoverIndex !== null && (
          <g>
            <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={PADDING} y2={plotHeight} stroke="var(--muted)" strokeWidth="1" />
            <circle cx={xFor(hoverIndex)} cy={yFor(valueOf(hovered))} r="4" fill={LINE_COLOR} stroke="var(--card)" strokeWidth="2" />
          </g>
        )}
        {interactive && (
          <rect
            x={PADDING}
            y={0}
            width={Math.max(1, plotRight - PADDING * 2)}
            height={height}
            fill="transparent"
            style={{ touchAction: 'none' }}
            onPointerDown={onMove}
            onPointerMove={onMove}
            onPointerLeave={() => setHoverIndex(null)}
          />
        )}
      </svg>
      {hovered && hoverIndex !== null && (
        <div className="card pointer-events-none absolute top-2 space-y-0.5 p-2 text-xs shadow-md" style={xFor(hoverIndex) < width / 2 ? { right: axisWidth + 4 } : { left: 8 }}>
          <div className="font-semibold">{hovered.date}</div>
          <div>
            {hovered.close.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            {percent && base ? ` (${valueOf(hovered) > 0 ? '+' : ''}${valueOf(hovered).toFixed(2)}%)` : ''}
          </div>
          {hoveredSignal && <div className="font-medium">Signal: {SIGNAL_LABELS[hoveredSignal.signal] ?? hoveredSignal.signal}</div>}
        </div>
      )}
    </div>
  );
}
