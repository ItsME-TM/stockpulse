'use client';

// Stock page chart: the price line with signal dots, plus indicators you turn on with the chips above it (all off at
// first): the 50 and 200-day averages, RSI(14) in its own panel, volume bars, Fibonacci retracement lines, and the
// older SMA20 and Bollinger bands. Up to three panels on one date axis, each with its own scale (never two scales on
// one panel), and one crosshair across all of them. The chips are shared with the full view.
import { Dispatch, SetStateAction, useState } from 'react';
import type { TechnicalPoint } from '@/lib/indicators/series';
import { fibRetracement } from '@/lib/indicators/fibonacci';
import { filterByRange, indexAtShare, pointerShare, RangeKey, rangeOptions, scaleHeights } from '@/lib/ui/chart-range';
import { useElementWidth } from './useElementWidth';
import { axisDate, dateTickIndexes, niceScale, tickAnchor, tickCountFor, tickNumber } from './chartAxis';
import { ChartFill, ChartFullView, FilterChip, FilterGroup, RangeChips, useFullView } from './ChartFullView';

interface SignalMarker {
  date: string;
  signal: string;
}

// Categorical slots 1-3 of the dataviz palette, checked on the dark card (#111724): lightness band, colour-blind
// separation and contrast all pass. The averages are also dashed, so they differ from the price by more than colour.
const PRICE_COLOR = '#338ced';
const SMA20_COLOR = '#e76624';
const SMA50_COLOR = '#00a888';
const SMA200_COLOR = '#d6409f';
const FIB_COLOR = '#c9a227';
const BAND_FILL = 'rgb(143 153 170 / 0.12)'; // --muted, faint: the band is context, not a series
const VOLUME_COLOR = '#4a5568';
const RSI_COLOR = '#9887ef';
const MARKER_COLORS: Record<string, string> = {
  STRONG_BUY: '#2f6fe6',
  BUY: '#5b9dff',
  HOLD: '#6b7689',
  SELL: '#f59e4b',
  STRONG_SELL: '#c2530f',
};
const SIGNAL_LABELS: Record<string, string> = {
  STRONG_BUY: 'Strong buy',
  BUY: 'Buy',
  HOLD: 'Hold',
  SELL: 'Sell',
  STRONG_SELL: 'Strong sell',
};

const DEFAULT_WIDTH = 640;
const NARROW_WIDTH = 480;
const PAD_LEFT = 8;
const PAD_RIGHT = 48; // room for the axis numbers on the right
const PANEL_GAP = 10;
const LEGEND_ROOM = 30; // the legend row above the chart and the gap under it, in the full view

function fmt(value: number | null, digits = 2): string {
  if (value === null) return '-';
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtVolume(value: number | null): string {
  if (value === null) return '-';
  // Up to two decimals, trailing zeros dropped, so round scale steps read exactly (1.25M, 2.5k).
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))}M`;
  if (value >= 1_000) return `${Number((value / 1_000).toFixed(1))}k`;
  return String(Math.round(value));
}

function polyline(values: (number | null)[], xFor: (index: number) => number, yFor: (value: number) => number): string {
  return values
    .map((value, index) => (value === null ? null : `${xFor(index).toFixed(1)},${yFor(value).toFixed(1)}`))
    .filter(Boolean)
    .join(' ');
}

// What the chips turn on and off. ma = the 50-day and 200-day averages together.
export interface TechnicalLayers {
  ma: boolean;
  rsi: boolean;
  volume: boolean;
  fib: boolean;
  sma20: boolean;
  bands: boolean;
  signals: boolean;
}

// Only the price and the signal dots at first; every indicator is turned on with its chip.
export const DEFAULT_LAYERS: TechnicalLayers = { ma: false, rsi: false, volume: false, fib: false, sma20: false, bands: false, signals: true };

const LAYER_CHIPS: { key: keyof TechnicalLayers; label: string; color?: string }[] = [
  { key: 'ma', label: '50 & 200-day avg', color: SMA200_COLOR },
  { key: 'rsi', label: 'RSI', color: RSI_COLOR },
  { key: 'volume', label: 'Volume', color: VOLUME_COLOR },
  { key: 'fib', label: 'Fibonacci', color: FIB_COLOR },
  { key: 'sma20', label: 'SMA20', color: SMA20_COLOR },
  { key: 'bands', label: 'Bollinger bands' },
  { key: 'signals', label: 'Signal dots', color: MARKER_COLORS.BUY },
];

type SetLayers = Dispatch<SetStateAction<TechnicalLayers>>;

// The chips worth offering for this data (no RSI chip without RSI values, no signal chip without signals).
function availableChips(points: TechnicalPoint[], markers: SignalMarker[]) {
  return LAYER_CHIPS.filter((chip) => (chip.key === 'signals' ? markers.length > 0 : chip.key === 'rsi' ? points.some((point) => point.rsi14 !== null) : true));
}

function LayerChips({ points, markers, layers, setLayers }: { points: TechnicalPoint[]; markers: SignalMarker[]; layers: TechnicalLayers; setLayers: SetLayers }) {
  return (
    <FilterGroup label="Indicators">
      {availableChips(points, markers).map((chip) => (
        <FilterChip key={chip.key} on={layers[chip.key]} color={chip.color} onClick={() => setLayers((current) => ({ ...current, [chip.key]: !current[chip.key] }))}>
          {chip.label}
        </FilterChip>
      ))}
    </FilterGroup>
  );
}

export function TechnicalChart({ points, markers = [] }: { points: TechnicalPoint[]; markers?: SignalMarker[] }) {
  const [layers, setLayers] = useState<TechnicalLayers>(DEFAULT_LAYERS);
  if (points.length < 2) return <p className="text-sm muted">Not enough price history yet.</p>;
  return (
    <div className="space-y-2">
      <LayerChips points={points} markers={markers} layers={layers} setLayers={setLayers} />
      <TechnicalPlot points={points} markers={markers} layers={layers} fullViewButton={<TechnicalFullView points={points} markers={markers} layers={layers} setLayers={setLayers} />} />
    </div>
  );
}

function TechnicalFullView({ points, markers, layers, setLayers }: { points: TechnicalPoint[]; markers: SignalMarker[]; layers: TechnicalLayers; setLayers: SetLayers }) {
  const options = rangeOptions(points.map((point) => point.date));
  const [range, setRange] = useState<RangeKey>('All');
  const chosen = options.includes(range) ? range : 'All';
  const shown = filterByRange(points, (point) => point.date, chosen);
  return (
    <ChartFullView
      title="Price, trend and momentum"
      hint="Drag along the chart to read each day."
      controls={
        <>
          <RangeChips options={options} value={chosen} onChange={setRange} />
          <LayerChips points={points} markers={markers} layers={layers} setLayers={setLayers} />
        </>
      }
    >
      <ChartFill>{(height) => <TechnicalPlot points={shown} markers={markers} layers={layers} fillHeight={height} />}</ChartFill>
    </ChartFullView>
  );
}

// layers: what to draw (the chips' choices). fillHeight: draw at this total height (the full view), sharing it
// between the panels in their usual proportions.
function TechnicalPlot({
  points,
  markers = [],
  layers = DEFAULT_LAYERS,
  fillHeight,
  fullViewButton,
}: {
  points: TechnicalPoint[];
  markers?: SignalMarker[];
  layers?: TechnicalLayers;
  fillHeight?: number;
  fullViewButton?: React.ReactNode;
}) {
  const fullView = useFullView();
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  if (points.length < 2) return <p className="text-sm muted">Not enough price history yet.</p>;

  const narrow = width < NARROW_WIDTH;
  const hasRsi = layers.rsi && points.some((point) => point.rsi14 !== null);
  const showVolume = layers.volume;
  const usual = [narrow ? 180 : 220, showVolume ? (narrow ? 40 : 52) : 0, hasRsi ? (narrow ? 56 : 72) : 0];
  const gaps = PANEL_GAP * ((showVolume ? 1 : 0) + (hasRsi ? 1 : 0));
  const [priceHeight, volumeHeight, rsiHeight] = fillHeight ? scaleHeights(usual, fillHeight - LEGEND_ROOM - 6 - gaps - 4 - 18, 0) : usual;
  const priceTop = 6;
  const volumeTop = priceTop + priceHeight + (showVolume ? PANEL_GAP : 0);
  const rsiTop = volumeTop + volumeHeight + (hasRsi ? PANEL_GAP : 0);
  const axisY = rsiTop + rsiHeight + 4; // date axis under the last panel
  const height = axisY + 18;
  const shownMarkers = layers.signals ? markers : [];

  const plotWidth = Math.max(1, width - PAD_LEFT - PAD_RIGHT);
  const step = plotWidth / (points.length - 1);
  const xFor = (index: number) => PAD_LEFT + index * step;

  // Price panel: scale covers the price, both averages and the bands, so nothing runs off the top.
  const priceValues = points
    .flatMap((point) => [
      point.close,
      layers.sma20 ? point.sma20 : null,
      layers.ma ? point.sma50 : null,
      layers.ma ? point.sma200 : null,
      layers.bands ? point.bbUpper : null,
      layers.bands ? point.bbLower : null,
    ])
    .filter((value): value is number => value !== null);
  // Round-number price scale (e.g. 140, 150, 160), about one label every 32px.
  const priceScale = niceScale(Math.min(...priceValues), Math.max(...priceValues), tickCountFor(priceHeight));
  const priceLow = priceScale.low;
  const priceRange = priceScale.high - priceScale.low || 1;
  const yPrice = (value: number) => priceTop + priceHeight - ((value - priceLow) / priceRange) * priceHeight;

  // Fibonacci lines from the highest and lowest close shown (they sit between the two, so inside the price scale).
  // A label is left off when it would sit on top of the one before it.
  const fib = layers.fib ? fibRetracement(points.map((point) => point.close)) : null;
  let lastFibLabelY = Number.NEGATIVE_INFINITY;
  const fibLines = (fib?.levels ?? []).map((level) => {
    const y = yPrice(level.price);
    const labelled = Math.abs(y - lastFibLabelY) >= 11;
    if (labelled) lastFibLabelY = y;
    return { ...level, y, labelled };
  });
  const hasSma200 = layers.ma && points.some((point) => point.sma200 !== null);

  const volumes = points.map((point) => point.volume ?? 0);
  // Volume scale from 0 to a round number above the busiest day, with a labelled middle step when the panel has room.
  const volumeScale = niceScale(0, Math.max(...volumes) || 1, narrow ? 2 : 3);
  const volumeMax = volumeScale.high;
  const yVolume = (value: number) => volumeTop + volumeHeight - (value / volumeMax) * volumeHeight;
  const barWidth = Math.max(1, Math.min(8, step - 2)); // 2px gap between bars where there is room

  const yRsi = (value: number) => rsiTop + rsiHeight - (value / 100) * rsiHeight;

  // Band: upper edge left to right, lower edge back, closed.
  const bandIndexes = points.map((point, index) => (point.bbUpper !== null && point.bbLower !== null ? index : -1)).filter((index) => index >= 0);
  const bandPath =
    layers.bands && bandIndexes.length > 1
      ? [
          ...bandIndexes.map((index) => `${xFor(index).toFixed(1)},${yPrice(points[index].bbUpper as number).toFixed(1)}`),
          ...[...bandIndexes].reverse().map((index) => `${xFor(index).toFixed(1)},${yPrice(points[index].bbLower as number).toFixed(1)}`),
        ].join(' ')
      : null;

  const indexByDate = new Map(points.map((point, index) => [point.date, index]));
  const firstDate = points[0].date;
  const lastDate = points[points.length - 1].date;
  const dateIndexes = dateTickIndexes(points.length, plotWidth);

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const share = pointerShare(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), Boolean(fullView?.turned));
    setHoverIndex(indexAtShare(share, points.length));
  }

  const hovered = hoverIndex === null ? null : (points[hoverIndex] ?? null);
  const hoveredSignal = hovered ? shownMarkers.find((marker) => marker.date === hovered.date) : undefined;
  const last = points[points.length - 1];
  const legend = [
    { label: 'Price (Rs)', color: PRICE_COLOR, dash: undefined, on: true },
    { label: '50-day avg', color: SMA50_COLOR, dash: '2 3', on: layers.ma },
    { label: '200-day avg', color: SMA200_COLOR, dash: '8 4', on: hasSma200 },
    { label: 'SMA20', color: SMA20_COLOR, dash: '5 3', on: layers.sma20 },
    { label: 'Fibonacci', color: FIB_COLOR, dash: '1 3', on: fib !== null },
  ].filter((item) => item.on);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" aria-label="Legend">
        {legend.map((item) => (
          <span key={item.label} className="flex items-center gap-1.5">
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="18" y2="3" stroke={item.color} strokeWidth="2" strokeDasharray={item.dash} />
            </svg>
            {item.label}
          </span>
        ))}
        {layers.bands && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: 'rgb(143 153 170 / 0.25)' }} aria-hidden="true" />
            Bollinger bands
          </span>
        )}
        {shownMarkers.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: MARKER_COLORS.BUY }} aria-hidden="true" />
            Signal days
          </span>
        )}
        {fullViewButton && <span className="ml-auto">{fullViewButton}</span>}
      </div>
      <div ref={frameRef} className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} className="block" role="img" aria-label="Price chart with the indicators you turned on">
          {/* Price panel */}
          {priceScale.ticks.map((value) => (
            <g key={value}>
              <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={yPrice(value)} y2={yPrice(value)} stroke="var(--line)" strokeWidth="1" />
              <text x={width - PAD_RIGHT + 6} y={yPrice(value) + 3} fontSize="10" fill="var(--muted)">
                {tickNumber(value, priceScale.step)}
              </text>
            </g>
          ))}
          {bandPath && <polygon points={bandPath} fill={BAND_FILL} />}
          {fibLines.map((level) => (
            <g key={`fib-${level.ratio}`}>
              <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={level.y} y2={level.y} stroke={FIB_COLOR} strokeWidth="1" strokeDasharray="1 3" opacity={level.ratio === 0 || level.ratio === 1 ? 0.6 : 0.9} />
              {level.labelled && (
                <text x={PAD_LEFT + 2} y={level.y - 2} fontSize={narrow ? 9 : 10} fill={FIB_COLOR}>
                  {`${level.label} · ${fmt(level.price)}`}
                </text>
              )}
            </g>
          ))}
          {layers.ma && <polyline points={polyline(points.map((point) => point.sma200), xFor, yPrice)} fill="none" stroke={SMA200_COLOR} strokeWidth="1.75" strokeDasharray="8 4" />}
          {layers.ma && <polyline points={polyline(points.map((point) => point.sma50), xFor, yPrice)} fill="none" stroke={SMA50_COLOR} strokeWidth="1.5" strokeDasharray="2 3" />}
          {layers.sma20 && <polyline points={polyline(points.map((point) => point.sma20), xFor, yPrice)} fill="none" stroke={SMA20_COLOR} strokeWidth="1.5" strokeDasharray="5 3" />}
          <polyline className="chart-line" pathLength={1} points={polyline(points.map((point) => point.close), xFor, yPrice)} fill="none" stroke={PRICE_COLOR} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {shownMarkers.map((marker) => {
            const index = indexByDate.get(marker.date);
            if (index === undefined) return null;
            return (
              <circle key={marker.date} className="chart-marker" cx={xFor(index)} cy={yPrice(points[index].close)} r={4.5} fill={MARKER_COLORS[marker.signal] ?? '#6b7689'} stroke="var(--card)" strokeWidth={2}>
                <title>{`${marker.date}: ${SIGNAL_LABELS[marker.signal] ?? marker.signal}`}</title>
              </circle>
            );
          })}

          {/* Volume panel */}
          {showVolume && (
            <g>
          {/* Volume scale on the right: round steps from 0 ("Vol" marks the panel) up to just above the busiest day. */}
          {volumeScale.ticks.map((value) =>
            value === 0 ? null : (
              <g key={`vol-${value}`}>
                <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={yVolume(value)} y2={yVolume(value)} stroke="var(--line)" strokeWidth="1" strokeDasharray="2 3" />
                <text x={width - PAD_RIGHT + 6} y={yVolume(value) + (value === volumeMax ? 8 : 3)} fontSize="10" fill="var(--muted)">
                  {fmtVolume(value)}
                </text>
              </g>
            ),
          )}
          <text x={width - PAD_RIGHT + 6} y={volumeTop + volumeHeight - 1} fontSize="10" fill="var(--muted)">
            Vol
          </text>
          {points.map((point, index) =>
            point.volume ? (
              <rect
                key={point.date}
                x={xFor(index) - barWidth / 2}
                y={yVolume(point.volume)}
                width={barWidth}
                height={Math.max(1, volumeTop + volumeHeight - yVolume(point.volume))}
                rx={Math.min(2, barWidth / 2)}
                fill={hoverIndex === index ? 'var(--muted)' : VOLUME_COLOR}
              />
            ) : null,
          )}
          <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={volumeTop + volumeHeight} y2={volumeTop + volumeHeight} stroke="var(--line)" strokeWidth="1" />

            </g>
          )}

          {/* RSI panel: 70 = overbought, 30 = oversold */}
          {hasRsi && (
            <g>
              <rect x={PAD_LEFT} y={yRsi(70)} width={plotWidth} height={yRsi(30) - yRsi(70)} fill="rgb(143 153 170 / 0.06)" />
              {[30, 70].map((level) => (
                <g key={level}>
                  <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={yRsi(level)} y2={yRsi(level)} stroke="var(--line)" strokeWidth="1" strokeDasharray="3 3" />
                  <text x={width - PAD_RIGHT + 6} y={yRsi(level) + 3} fontSize="10" fill="var(--muted)">
                    {level}
                  </text>
                </g>
              ))}
              <text x={width - PAD_RIGHT + 6} y={rsiTop + 9} fontSize="10" fill="var(--muted)">
                RSI
              </text>
              <polyline points={polyline(points.map((point) => point.rsi14), xFor, yRsi)} fill="none" stroke={RSI_COLOR} strokeWidth="1.5" strokeLinejoin="round" />
            </g>
          )}

          {/* Date axis under all three panels */}
          <line x1={PAD_LEFT} x2={width - PAD_RIGHT} y1={axisY} y2={axisY} stroke="var(--line)" strokeWidth="1" />
          {dateIndexes.map((index, position) => (
            <g key={`date-${index}`}>
              <line x1={xFor(index)} x2={xFor(index)} y1={axisY} y2={axisY + 3} stroke="var(--muted)" strokeWidth="1" />
              <text x={xFor(index)} y={height - 3} fontSize="10" fill="var(--muted)" textAnchor={tickAnchor(position, dateIndexes.length)}>
                {axisDate(points[index].date, firstDate, lastDate)}
              </text>
            </g>
          ))}

          {/* Crosshair across all panels */}
          {hovered && hoverIndex !== null && (
            <g>
              <line x1={xFor(hoverIndex)} x2={xFor(hoverIndex)} y1={priceTop} y2={axisY} stroke="var(--muted)" strokeWidth="1" />
              <circle cx={xFor(hoverIndex)} cy={yPrice(hovered.close)} r="4" fill={PRICE_COLOR} stroke="var(--card)" strokeWidth="2" />
              {hasRsi && hovered.rsi14 !== null && <circle cx={xFor(hoverIndex)} cy={yRsi(hovered.rsi14)} r="3.5" fill={RSI_COLOR} stroke="var(--card)" strokeWidth="2" />}
            </g>
          )}
          <rect
            x={PAD_LEFT}
            y={0}
            width={plotWidth}
            height={height}
            fill="transparent"
            style={{ touchAction: fullView ? 'none' : 'pan-y' }}
            onPointerDown={onMove}
            onPointerMove={onMove}
            onPointerLeave={() => setHoverIndex(null)}
          />
        </svg>
        {hovered && (
          <div
            className="card pointer-events-none absolute top-2 space-y-0.5 p-2 text-xs shadow-md"
            // Keep the box on the side away from the pointer so it never covers what you are reading.
            style={hoverIndex !== null && xFor(hoverIndex) < width / 2 ? { right: PAD_RIGHT + 4 } : { left: 8 }}
          >
            <div className="font-semibold">{hovered.date}</div>
            <div>Close: {fmt(hovered.close)}</div>
            {layers.ma && (
              <div>
                50-day: {fmt(hovered.sma50)} · 200-day: {fmt(hovered.sma200)}
              </div>
            )}
            {layers.sma20 && <div>SMA20: {fmt(hovered.sma20)}</div>}
            {layers.bands && (
              <div>
                Bands: {fmt(hovered.bbLower)} – {fmt(hovered.bbUpper)}
              </div>
            )}
            {showVolume && <div>Volume: {fmtVolume(hovered.volume)}</div>}
            {hasRsi && <div>RSI: {fmt(hovered.rsi14, 1)}</div>}
            {hoveredSignal && <div className="font-medium">Signal: {SIGNAL_LABELS[hoveredSignal.signal] ?? hoveredSignal.signal}</div>}
          </div>
        )}
      </div>
      {!fillHeight && <p className="text-xs muted">{footerLine(last, layers, hasRsi, hasSma200, fib)}</p>}
    </div>
  );
}

// The line under the stock page chart: the last close, then one short note for each indicator that is on.
function footerLine(last: TechnicalPoint, layers: TechnicalLayers, hasRsi: boolean, hasSma200: boolean, fib: ReturnType<typeof fibRetracement>): string {
  const parts = [`Last close ${fmt(last.close)}.`];
  if (layers.ma) {
    if (!hasSma200) parts.push('The 200-day average needs 200 trading days of prices, and this stock has fewer so far.');
    else if (last.sma50 !== null && last.sma200 !== null) {
      parts.push(`The 50-day average is ${last.sma50 >= last.sma200 ? 'above' : 'below'} the 200-day, and the price is ${last.close >= last.sma200 ? 'above' : 'below'} the 200-day.`);
    }
  }
  if (hasRsi && last.rsi14 !== null) {
    parts.push(`RSI ${fmt(last.rsi14, 1)}${last.rsi14 >= 70 ? ' (overbought zone)' : last.rsi14 <= 30 ? ' (oversold zone)' : ''}: above 70 is stretched, below 30 is washed out.`);
  }
  if (fib) {
    parts.push(`Fibonacci lines run from the ${fib.direction === 'up' ? 'low up to the high' : 'high down to the low'} in the days shown (${fmt(fib.low)} to ${fmt(fib.high)}).`);
  }
  if (layers.bands) parts.push('Shaded band = Bollinger bands (20 days, 2 standard deviations).');
  if (!layers.ma && !hasRsi && !layers.volume && !fib && !layers.sma20 && !layers.bands) parts.push('Turn on an indicator above to add it to the chart.');
  return parts.join(' ');
}
