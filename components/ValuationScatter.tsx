'use client';

// Screener chart: price (P/E or P/BV) across, quality or income (ROE or dividend yield) up, dot size = company size.
// Top-left = cheap and good; bottom-right = expensive and weak. Uses the rows the screener's filters leave.
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useElementWidth } from './useElementWidth';
import { ChartFill, ChartFullView, ChoiceChips, FilterChip, FilterGroup } from './ChartFullView';

export interface ScatterRow {
  symbol: string;
  name: string;
  sector: string | null;
  pe: number | null;
  pbv: number | null;
  roePct: number | null;
  dividendYieldPct: number | null;
  marketCap: number | null;
  mine: boolean;
}

type XKey = 'pe' | 'pbv';
type YKey = 'roePct' | 'dividendYieldPct';

const X_OPTIONS: { key: XKey; label: string }[] = [
  { key: 'pe', label: 'P/E' },
  { key: 'pbv', label: 'P/BV' },
];
const Y_OPTIONS: { key: YKey; label: string }[] = [
  { key: 'roePct', label: 'ROE %' },
  { key: 'dividendYieldPct', label: 'Dividend yield %' },
];

// Dataviz palette slot 1 for every stock, slot 2 for yours (also ringed, so it is not colour alone).
const DOT_COLOR = '#338ced';
const MINE_COLOR = '#e76624';
const DEFAULT_WIDTH = 640;
const PAD = { left: 40, right: 12, top: 12, bottom: 30 };

function quantile(sorted: number[], share: number): number {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * share;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

function niceTicks(low: number, high: number, count = 4): number[] {
  const raw = (high - low) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= raw) ?? raw;
  const ticks: number[] = [];
  for (let value = Math.ceil(low / step) * step; value <= high + 1e-9; value += step) ticks.push(Math.round(value * 1000) / 1000);
  return ticks;
}

function capText(value: number | null): string {
  if (value === null) return '-';
  if (value >= 1e9) return `Rs ${(value / 1e9).toFixed(1)} bn`;
  return `Rs ${(value / 1e6).toFixed(0)} mn`;
}

// Which rows can be drawn for these two measures, and the scale. Loss-makers have no P/E and negative book has no
// meaningful P/BV: only positive values are plotted.
function scatterData(rows: ScatterRow[], xKey: XKey, yKey: YKey) {
  const usable = rows.filter((row) => row[xKey] !== null && (row[xKey] as number) > 0 && row[yKey] !== null);
  const xs = usable.map((row) => row[xKey] as number).sort((a, b) => a - b);
  const ys = usable.map((row) => row[yKey] as number).sort((a, b) => a - b);
  // A few extreme values (P/E of 400) would squash everyone else into a corner: clip to the 2nd-95th percentile.
  const xHigh = quantile(xs, 0.95);
  const yLow = Math.min(0, quantile(ys, 0.02));
  const yHigh = quantile(ys, 0.98);
  const inside = usable.filter((row) => (row[xKey] as number) <= xHigh && (row[yKey] as number) >= yLow && (row[yKey] as number) <= yHigh);
  const caps = inside.map((row) => row.marketCap ?? 0);
  return {
    inside,
    outside: usable.length - inside.length,
    skipped: rows.length - usable.length,
    xMax: xHigh || 1,
    yMin: yLow,
    yMax: yHigh || 1,
    xMedian: quantile(xs, 0.5),
    yMedian: quantile(ys, 0.5),
    capMax: Math.max(1, ...caps),
  };
}

// The dots, their scale and the hover card. fillHeight: draw at this height (the full view).
function ScatterPlot({ rows, xKey, yKey, fillHeight }: { rows: ScatterRow[]; xKey: XKey; yKey: YKey; fillHeight?: number }) {
  const [hover, setHover] = useState<ScatterRow | null>(null);
  const router = useRouter();
  const { ref: frameRef, width } = useElementWidth<HTMLDivElement>(DEFAULT_WIDTH);
  const height = fillHeight ?? (width < 480 ? 280 : 340);
  const chart = useMemo(() => scatterData(rows, xKey, yKey), [rows, xKey, yKey]);
  const plotWidth = Math.max(1, width - PAD.left - PAD.right);
  const plotHeight = height - PAD.top - PAD.bottom;
  const xFor = (value: number) => PAD.left + (value / chart.xMax) * plotWidth;
  const yFor = (value: number) => PAD.top + plotHeight - ((value - chart.yMin) / (chart.yMax - chart.yMin || 1)) * plotHeight;
  const maxExtra = width < 480 ? 5 : 9; // smaller dots on a phone, where the plot is narrow
  const radiusFor = (cap: number | null) => 2.5 + Math.sqrt((cap ?? 0) / chart.capMax) * maxExtra;
  const xLabel = X_OPTIONS.find((option) => option.key === xKey)!.label;
  const yLabel = Y_OPTIONS.find((option) => option.key === yKey)!.label;
  // Big dots first, so small ones stay visible on top; yours last of all.
  const ordered = [...chart.inside].sort((a, b) => Number(a.mine) - Number(b.mine) || (b.marketCap ?? 0) - (a.marketCap ?? 0));

  return (
    <div ref={frameRef} className="relative">
      {chart.inside.length === 0 ? (
        <p className="text-sm muted">No stocks with both numbers under the current filters.</p>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} className="block" role="img" aria-label={`${yLabel} against ${xLabel} for each stock`}>
          {niceTicks(0, chart.xMax).map((value) => (
            <g key={`x${value}`}>
              <line x1={xFor(value)} x2={xFor(value)} y1={PAD.top} y2={PAD.top + plotHeight} stroke="var(--line)" />
              <text x={xFor(value)} y={height - 14} fontSize="10" fill="var(--muted)" textAnchor="middle">
                {value}
              </text>
            </g>
          ))}
          {niceTicks(chart.yMin, chart.yMax).map((value) => (
            <g key={`y${value}`}>
              <line x1={PAD.left} x2={width - PAD.right} y1={yFor(value)} y2={yFor(value)} stroke={value === 0 ? 'var(--muted)' : 'var(--line)'} />
              <text x={PAD.left - 6} y={yFor(value) + 3} fontSize="10" fill="var(--muted)" textAnchor="end">
                {value}
              </text>
            </g>
          ))}
          <line x1={xFor(chart.xMedian)} x2={xFor(chart.xMedian)} y1={PAD.top} y2={PAD.top + plotHeight} stroke="var(--muted)" strokeDasharray="4 4" />
          <line x1={PAD.left} x2={width - PAD.right} y1={yFor(chart.yMedian)} y2={yFor(chart.yMedian)} stroke="var(--muted)" strokeDasharray="4 4" />
          <text x={width - PAD.right} y={height - 2} fontSize="10" fill="var(--muted)" textAnchor="end">
            {xLabel} →
          </text>
          <text x={PAD.left + 4} y={PAD.top + 10} fontSize="10" fill="var(--muted)">
            ↑ {yLabel}
          </text>
          {ordered.map((row) => (
            <circle
              key={row.symbol}
              cx={xFor(row[xKey] as number)}
              cy={yFor(row[yKey] as number)}
              r={radiusFor(row.marketCap)}
              fill={row.mine ? MINE_COLOR : DOT_COLOR}
              fillOpacity={row.mine ? 0.95 : hover?.symbol === row.symbol ? 1 : 0.55}
              stroke={row.mine ? 'var(--ink)' : 'var(--card)'}
              strokeWidth={row.mine ? 2 : 1}
              style={{ cursor: 'pointer' }}
              onPointerEnter={() => setHover(row)}
              onPointerLeave={() => setHover(null)}
              onClick={() => router.push(`/stocks/${encodeURIComponent(row.symbol)}`)}
            >
              <title>{row.symbol}</title>
            </circle>
          ))}
          {chart.inside
            .filter((row) => row.mine)
            .map((row) => (
              <text key={`label-${row.symbol}`} x={xFor(row[xKey] as number) + radiusFor(row.marketCap) + 3} y={yFor(row[yKey] as number) + 3} fontSize="10" fill="var(--ink)">
                {row.symbol.split('.')[0]}
              </text>
            ))}
        </svg>
      )}
      {hover && (
        <div className="card pointer-events-none absolute left-2 top-2 space-y-0.5 p-2 text-xs shadow-md">
          <div className="font-semibold">
            {hover.symbol} <span className="font-normal muted">{hover.sector ?? ''}</span>
          </div>
          <div className="muted">{hover.name}</div>
          <div>
            P/E {hover.pe?.toFixed(1) ?? '-'} · P/BV {hover.pbv?.toFixed(2) ?? '-'}
          </div>
          <div>
            ROE {hover.roePct?.toFixed(1) ?? '-'}% · Yield {hover.dividendYieldPct?.toFixed(1) ?? '-'}%
          </div>
          <div>Market cap {capText(hover.marketCap)}</div>
        </div>
      )}
    </div>
  );
}

export function ValuationScatter({ rows }: { rows: ScatterRow[] }) {
  const [xKey, setXKey] = useState<XKey>('pe');
  const [yKey, setYKey] = useState<YKey>('roePct');
  const chart = useMemo(() => scatterData(rows, xKey, yKey), [rows, xKey, yKey]);

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">Value map</h2>
          <p className="text-xs muted">Top-left is cheap and strong; bottom-right is expensive and weak. Dashed lines are the medians. Bigger dot = bigger company. Tap a dot to open the stock.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select className="input !w-auto" value={xKey} onChange={(event) => setXKey(event.target.value as XKey)} aria-label="Across">
            {X_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                Across: {option.label}
              </option>
            ))}
          </select>
          <select className="input !w-auto" value={yKey} onChange={(event) => setYKey(event.target.value as YKey)} aria-label="Up">
            {Y_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                Up: {option.label}
              </option>
            ))}
          </select>
          <ScatterFullView rows={rows} initialX={xKey} initialY={yKey} />
        </div>
      </div>
      <ScatterKey />
      <ScatterPlot rows={rows} xKey={xKey} yKey={yKey} />
      <p className="text-xs muted">
        {chart.inside.length} stocks shown
        {chart.outside > 0 ? ` · ${chart.outside} with extreme values left off so the rest stay readable` : ''}
        {chart.skipped > 0 ? ` · ${chart.skipped} without the numbers (e.g. loss-makers have no P/E)` : ''}. Follows the filters above.
      </p>
    </section>
  );
}

function ScatterKey() {
  return (
    <div className="flex flex-wrap gap-4 text-xs" aria-hidden="true">
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: DOT_COLOR, opacity: 0.7 }} /> Stock
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: MINE_COLOR, boxShadow: '0 0 0 2px var(--ink)' }} /> You hold it
      </span>
    </div>
  );
}

const ALL_SECTORS = '__all__';

// Full view: the two measures, one sector or all, and only the stocks you hold.
function ScatterFullView({ rows, initialX, initialY }: { rows: ScatterRow[]; initialX: XKey; initialY: YKey }) {
  const [xKey, setXKey] = useState<XKey>(initialX);
  const [yKey, setYKey] = useState<YKey>(initialY);
  const [sector, setSector] = useState<string>(ALL_SECTORS);
  const [mineOnly, setMineOnly] = useState(false);
  const sectors = useMemo(() => [...new Set(rows.map((row) => row.sector).filter((name): name is string => Boolean(name)))].sort(), [rows]);
  const hasMine = rows.some((row) => row.mine);
  const shown = useMemo(() => rows.filter((row) => (sector === ALL_SECTORS || row.sector === sector) && (!mineOnly || row.mine)), [rows, sector, mineOnly]);
  const counted = scatterData(shown, xKey, yKey);
  return (
    <ChartFullView
      title="Value map"
      hint={`${counted.inside.length} stocks shown. Top-left is cheap and strong. Tap a dot to open the stock.`}
      controls={
        <>
          <ChoiceChips<XKey> label="Across" options={X_OPTIONS} value={xKey} onChange={setXKey} />
          <ChoiceChips<YKey> label="Up" options={Y_OPTIONS} value={yKey} onChange={setYKey} />
          {sectors.length > 1 && (
            <label className="flex shrink-0 items-center gap-1 text-xs">
              <span className="muted">Sector</span>
              <select className="input !w-auto !min-h-0 !py-1 text-xs" value={sector} onChange={(event) => setSector(event.target.value)}>
                <option value={ALL_SECTORS}>All sectors</option>
                {sectors.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {hasMine && (
            <FilterGroup label="Stocks">
              <FilterChip on={mineOnly} color={MINE_COLOR} onClick={() => setMineOnly((on) => !on)}>
                Only yours
              </FilterChip>
            </FilterGroup>
          )}
        </>
      }
    >
      <ScatterKey />
      <ChartFill>{(height) => <ScatterPlot rows={shown} xKey={xKey} yKey={yKey} fillHeight={height} />}</ChartFill>
    </ChartFullView>
  );
}
