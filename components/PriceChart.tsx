interface PricePoint {
  date: string;
  close: number;
}

interface SignalMarker {
  date: string;
  signal: string;
}

const WIDTH = 600;
const HEIGHT = 200;
const PADDING = 8;
const MARKER_COLORS: Record<string, string> = {
  STRONG_BUY: '#0b5cad',
  BUY: '#3d8fd6',
  HOLD: '#8a8f98',
  SELL: '#e8890c',
  STRONG_SELL: '#b45309',
};

// Dependency-free SVG line chart with optional signal markers.
export function PriceChart({ points, markers = [], compact = false }: { points: PricePoint[]; markers?: SignalMarker[]; compact?: boolean }) {
  if (points.length < 2) return <p className="text-sm muted">Not enough price history yet.</p>;

  const closes = points.map((point) => point.close);
  const low = Math.min(...closes);
  const high = Math.max(...closes);
  const range = high - low || 1;
  const xFor = (index: number) => PADDING + (index / (points.length - 1)) * (WIDTH - PADDING * 2);
  const yFor = (value: number) => HEIGHT - PADDING - ((value - low) / range) * (HEIGHT - PADDING * 2);

  const linePoints = points.map((point, index) => `${xFor(index)},${yFor(point.close)}`).join(' ');
  const indexByDate = new Map(points.map((point, index) => [point.date, index]));

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className={compact ? 'h-12 w-full' : 'h-52 w-full'} role="img" aria-label="Price chart">
      <polyline className="chart-line" pathLength={1} points={linePoints} fill="none" stroke="currentColor" strokeWidth={compact ? 2 : 1.5} />
      {!compact &&
        markers.map((marker) => {
          const index = indexByDate.get(marker.date);
          if (index === undefined) return null;
          return (
            <circle key={marker.date} className="chart-marker" cx={xFor(index)} cy={yFor(points[index].close)} r={5} fill={MARKER_COLORS[marker.signal] ?? '#888'}>
              <title>{`${marker.date}: ${marker.signal}`}</title>
            </circle>
          );
        })}
    </svg>
  );
}
