'use client';

// Line chart of closing prices, with optional coloured dots where signals were given.
import { useId } from 'react';
import { useElementWidth } from './useElementWidth';
import { axisDate, axisNumber, dateTickIndexes, niceScale, tickAnchor, tickCountFor, tickNumber } from './chartAxis';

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

// Dependency-free SVG line chart with optional signal markers. Drawn at the real pixel width, so the line fills the card
// and the dots stay round on any screen. Every size shows its dates underneath and its price scale on the right, so the
// reader sees the time span and the values, not only the shape. compact: the small cards (dashboard, World prices).
export function PriceChart({
  points,
  markers = [],
  compact = false,
  valueLabel,
}: {
  points: PricePoint[];
  markers?: SignalMarker[];
  compact?: boolean;
  valueLabel?: string; // what the numbers are, for screen readers (e.g. "USD per barrel")
}) {
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  const fillId = `price-fill-${useId().replace(/:/g, '')}`; // unique per chart: several can be on one page
  if (points.length < 2) return <p className="text-sm muted">Not enough price history yet.</p>;
  let plotHeight = HEIGHT;
  if (width < NARROW_WIDTH) plotHeight = NARROW_HEIGHT;
  if (compact) plotHeight = COMPACT_HEIGHT;
  const height = plotHeight + DATE_ROW;
  const axisWidth = compact ? COMPACT_AXIS_WIDTH : AXIS_WIDTH;
  const plotRight = width - axisWidth;

  const closes = points.map((point) => point.close);
  const dataLow = Math.min(...closes);
  const dataHigh = Math.max(...closes);
  // Round-number scale (e.g. 140, 150, 160), one label about every 32px. The small cards keep the line filling the card
  // and put 2 or 3 round values inside its range.
  const scale = niceScale(dataLow, dataHigh, compact ? 3 : tickCountFor(plotHeight - PADDING * 2), compact);
  const { low, high } = scale;
  const range = high - low || 1;
  const xFor = (index: number) => PADDING + (index / (points.length - 1)) * (plotRight - PADDING * 2);
  const yFor = (value: number) => plotHeight - PADDING - ((value - low) / range) * (plotHeight - PADDING * 2);

  const linePoints = points.map((point, index) => `${xFor(index)},${yFor(point.close)}`).join(' ');
  // The same line closed along the bottom edge, filled with a fading tint.
  const areaPoints = `${xFor(0)},${plotHeight} ${linePoints} ${xFor(points.length - 1)},${plotHeight}`;
  const indexByDate = new Map(points.map((point, index) => [point.date, index]));
  const first = points[0].date;
  const last = points[points.length - 1].date;
  const dateIndexes = dateTickIndexes(points.length, plotRight - PADDING);
  const summary = `${valueLabel ? `${valueLabel}, ` : ''}from ${axisDate(first, first, last)} to ${axisDate(last, first, last)}, between ${axisNumber(dataLow, dataHigh - dataLow)} and ${axisNumber(dataHigh, dataHigh - dataLow)}`;

  return (
    <div ref={frameRef}>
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
              <circle key={marker.date} className="chart-marker" cx={xFor(index)} cy={yFor(points[index].close)} r={5} fill={MARKER_COLORS[marker.signal] ?? '#6b7689'} stroke="var(--card)" strokeWidth={2}>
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
      </svg>
    </div>
  );
}
