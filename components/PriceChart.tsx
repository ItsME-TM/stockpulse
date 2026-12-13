'use client';

// Line chart of closing prices, with optional coloured dots where signals were given.
import { useId } from 'react';
import { useElementWidth } from './useElementWidth';
import { shortDate } from '@/lib/market/overview';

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
const COMPACT_HEIGHT = 48;
const NARROW_WIDTH = 480; // phones: a slightly shorter chart
const NARROW_HEIGHT = 176;
const PADDING = 8;
const LINE_COLOR = '#5b9dff'; // the accent blue
const MARKER_COLORS: Record<string, string> = {
  STRONG_BUY: '#2f6fe6',
  BUY: '#5b9dff',
  HOLD: '#6b7689',
  SELL: '#f59e4b',
  STRONG_SELL: '#c2530f',
};

// Dependency-free SVG line chart with optional signal markers. Drawn at the real pixel width, so the line fills the card
// and the dots stay round on any screen.
// showDates: small start / middle / end dates under the line (used by the dashboard mini charts).
export function PriceChart({
  points,
  markers = [],
  compact = false,
  showDates = false,
}: {
  points: PricePoint[];
  markers?: SignalMarker[];
  compact?: boolean;
  showDates?: boolean;
}) {
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  const fillId = `price-fill-${useId().replace(/:/g, '')}`; // unique per chart: several can be on one page
  if (points.length < 2) return <p className="text-sm muted">Not enough price history yet.</p>;
  let height = HEIGHT;
  if (width < NARROW_WIDTH) height = NARROW_HEIGHT;
  if (compact) height = COMPACT_HEIGHT;

  const closes = points.map((point) => point.close);
  const low = Math.min(...closes);
  const high = Math.max(...closes);
  const range = high - low || 1;
  const xFor = (index: number) => PADDING + (index / (points.length - 1)) * (width - PADDING * 2);
  const yFor = (value: number) => height - PADDING - ((value - low) / range) * (height - PADDING * 2);

  const linePoints = points.map((point, index) => `${xFor(index)},${yFor(point.close)}`).join(' ');
  // The same line closed along the bottom edge, filled with a fading tint.
  const areaPoints = `${xFor(0)},${height} ${linePoints} ${xFor(points.length - 1)},${height}`;
  const indexByDate = new Map(points.map((point, index) => [point.date, index]));

  return (
    <div ref={frameRef}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" className="block" role="img" aria-label="Price chart">
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={LINE_COLOR} stopOpacity={0.28} />
            <stop offset="100%" stopColor={LINE_COLOR} stopOpacity={0} />
          </linearGradient>
        </defs>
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
      </svg>
      {showDates && (
        <div className="mt-1 flex justify-between text-[10px] leading-none muted">
          <span>{shortDate(points[0].date)}</span>
          <span>{shortDate(points[Math.floor((points.length - 1) / 2)].date)}</span>
          <span>{shortDate(points[points.length - 1].date)}</span>
        </div>
      )}
    </div>
  );
}
