'use client';
// Portfolio page chart: a donut of your money by sector, and each holding's weight next to its target (set on the Risk page).
// The full view shows either the sectors (a bigger donut) or the holdings, which can be narrowed to one sector.
import { useState } from 'react';
import Link from 'next/link';
import type { Allocation, StockSlice } from '@/lib/portfolio/allocation';
import { ChartFill, ChartFullView, ChoiceChips } from './ChartFullView';

// The 8-hue categorical palette from the dataviz skill, dark-mode steps, checked on the card (#111724) with its
// validator: lightness band, chroma, colour-blind separation of neighbours and contrast all pass.
const SECTOR_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const WEIGHT_COLOR = '#338ced';

const SIZE = 180;
const RADIUS = 80;
const THICKNESS = 26;

function arcPath(start: number, end: number): string {
  // Angles in turns (0..1), clockwise from 12 o'clock; a ring segment between the outer and inner radius.
  // Drawn in a SIZE x SIZE box; a bigger donut is the same drawing scaled by its viewBox.
  const outer = RADIUS;
  const inner = RADIUS - THICKNESS;
  const center = SIZE / 2;
  const point = (turn: number, radius: number) => {
    const angle = turn * 2 * Math.PI - Math.PI / 2;
    return `${(center + radius * Math.cos(angle)).toFixed(2)} ${(center + radius * Math.sin(angle)).toFixed(2)}`;
  };
  const large = end - start > 0.5 ? 1 : 0;
  return [`M ${point(start, outer)}`, `A ${outer} ${outer} 0 ${large} 1 ${point(end, outer)}`, `L ${point(end, inner)}`, `A ${inner} ${inner} 0 ${large} 0 ${point(start, inner)}`, 'Z'].join(' ');
}

function pct(value: number | null): string {
  return value === null ? '-' : `${value.toFixed(1)}%`;
}

export function AllocationChart({ allocation }: { allocation: Allocation }) {
  if (allocation.sectors.length === 0) return null;
  const biggest = allocation.sectors[0];

  return (
    <section className="card space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Where your money is</h2>
          <p className="text-xs muted">
            Share of your portfolio value at the last close. {biggest.sector} is the biggest slice at {pct(biggest.pct)}
            {biggest.pct >= 40 ? ': a lot riding on one sector.' : '.'}
          </p>
        </div>
        <AllocationFullView allocation={allocation} />
      </div>

      {/* minmax(0, 1fr), not a bare column: a bare grid column grows to its widest line, which pushed the donut and the
          sector list past the right edge of a phone. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
        <Donut allocation={allocation} />

        <SectorList allocation={allocation} />
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Each holding vs your target</h3>
        {!allocation.hasTargets && (
          <p className="text-xs muted">
            No targets set yet. Set them on the{' '}
            <Link href="/risk#rebalance" className="underline">
              Risk page
            </Link>{' '}
            to see how far each holding has drifted.
          </p>
        )}
        <HoldingBars stocks={allocation.stocks} hasTargets={allocation.hasTargets} />
      </div>
    </section>
  );
}

function Donut({ allocation, size = SIZE }: { allocation: Allocation; size?: number }) {
  let cursor = 0;
  const segments = allocation.sectors.map((slice) => {
    const start = cursor;
    cursor += slice.pct / 100;
    return { slice, start, end: cursor };
  });
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={size} height={size} className="mx-auto block h-auto max-w-full" role="img" aria-label="Portfolio value by sector">
      {segments.length === 1 ? (
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS - THICKNESS / 2} fill="none" stroke={SECTOR_COLORS[segments[0].slice.colorIndex]} strokeWidth={THICKNESS}>
          <title>{`${segments[0].slice.sector}: 100%`}</title>
        </circle>
      ) : (
        segments.map(({ slice, start, end }) => (
          // A 2px card-coloured edge between slices keeps neighbours apart.
          <path key={slice.sector} d={arcPath(start, end)} fill={SECTOR_COLORS[slice.colorIndex]} stroke="var(--card)" strokeWidth={2}>
            <title>{`${slice.sector}: ${pct(slice.pct)} (${slice.symbols.join(', ')})`}</title>
          </path>
        ))
      )}
      <text x={SIZE / 2} y={SIZE / 2 - 2} textAnchor="middle" fontSize="12" fill="var(--muted)">
        {allocation.sectors.length} {allocation.sectors.length === 1 ? 'sector' : 'sectors'}
      </text>
      <text x={SIZE / 2} y={SIZE / 2 + 14} textAnchor="middle" fontSize="12" fill="var(--muted)">
        {allocation.stocks.length} {allocation.stocks.length === 1 ? 'stock' : 'stocks'}
      </text>
    </svg>
  );
}

function SectorList({ allocation }: { allocation: Allocation }) {
  return (
    <ul className="space-y-1.5 text-sm" aria-label="Sectors">
      {allocation.sectors.map((slice) => (
        <li key={slice.sector} className="flex items-baseline gap-2">
          <span className="inline-block h-2.5 w-2.5 shrink-0 translate-y-[1px] rounded-sm" style={{ background: SECTOR_COLORS[slice.colorIndex] }} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {slice.sector}
            {/* Wraps onto more lines instead of running off the screen, so every symbol stays readable. */}
            <span className="block break-words text-xs muted">{slice.symbols.join(', ')}</span>
          </span>
          <span className="shrink-0 text-right tabular-nums">
            {pct(slice.pct)}
            {allocation.hasTargets && <span className="block text-xs muted">target {pct(slice.targetPct)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function HoldingBars({ stocks, hasTargets }: { stocks: StockSlice[]; hasTargets: boolean }) {
  const maxWeight = Math.max(...stocks.map((stock) => Math.max(stock.pct, stock.targetPct ?? 0)), 1);
  return (
    <>
      <div className="flex flex-wrap gap-4 text-xs" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: WEIGHT_COLOR }} />
          Now
        </span>
        {hasTargets && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-0.5" style={{ background: 'var(--ink)' }} />
            Target
          </span>
        )}
      </div>
      <ul className="space-y-1.5">
        {stocks.map((stock) => {
          const drift = stock.targetPct === null ? null : stock.pct - stock.targetPct;
          return (
            <li key={stock.symbol} className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-x-3 text-sm" title={`${stock.symbol}: ${pct(stock.pct)} now${stock.targetPct !== null ? `, target ${pct(stock.targetPct)}` : ''}`}>
              <Link href={`/stocks/${encodeURIComponent(stock.symbol)}`} className="truncate underline">
                {stock.symbol.split('.')[0]}
              </Link>
              <div className="relative h-2.5 rounded-sm" style={{ background: 'var(--line-soft)' }}>
                <div className="absolute inset-y-0 left-0 rounded-r" style={{ width: `${(stock.pct / maxWeight) * 100}%`, background: WEIGHT_COLOR }} />
                {stock.targetPct !== null && (
                  <div className="absolute inset-y-[-3px] w-0.5" style={{ left: `calc(${(stock.targetPct / maxWeight) * 100}% - 1px)`, background: 'var(--ink)' }} />
                )}
              </div>
              <span className="text-right text-xs tabular-nums">
                {pct(stock.pct)}
                {drift !== null && Math.abs(drift) >= 0.1 && (
                  <span className="block muted">
                    {drift > 0 ? '+' : ''}
                    {drift.toFixed(1)} pts
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

type AllocationView = 'sectors' | 'holdings';
const ALL_SECTORS = '__all__';

function AllocationFullView({ allocation }: { allocation: Allocation }) {
  const [view, setView] = useState<AllocationView>('sectors');
  const [sector, setSector] = useState<string>(ALL_SECTORS);
  const stocks = sector === ALL_SECTORS ? allocation.stocks : allocation.stocks.filter((stock) => stock.sector === sector);
  return (
    <ChartFullView
      title="Where your money is"
      controls={
        <>
          <ChoiceChips<AllocationView>
            label="Show"
            options={[
              { key: 'sectors', label: 'Sectors' },
              { key: 'holdings', label: 'Holdings vs target' },
            ]}
            value={view}
            onChange={setView}
          />
          {view === 'holdings' && allocation.sectors.length > 1 && (
            <label className="flex shrink-0 items-center gap-1 text-xs">
              <span className="muted">Sector</span>
              <select className="input !w-auto !min-h-0 !py-1 text-xs" value={sector} onChange={(event) => setSector(event.target.value)}>
                <option value={ALL_SECTORS}>All sectors</option>
                {allocation.sectors.map((slice) => (
                  <option key={slice.sector} value={slice.sector}>
                    {slice.sector}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      }
    >
      {view === 'sectors' ? (
        <ChartFill>
          {(height) => (
            // Side by side whatever the screen width: the turned view is wide even on a phone held upright.
            <div className="flex h-full items-center gap-6">
              <div className="shrink-0">
                <Donut allocation={allocation} size={Math.max(140, Math.min(height, 420))} />
              </div>
              <div className="max-h-full min-w-0 flex-1 overflow-y-auto">
                <SectorList allocation={allocation} />
              </div>
            </div>
          )}
        </ChartFill>
      ) : stocks.length === 0 ? (
        <p className="text-sm muted">No holdings in this sector.</p>
      ) : (
        <div className="space-y-2">
          <HoldingBars stocks={stocks} hasTargets={allocation.hasTargets} />
        </div>
      )}
    </ChartFullView>
  );
}
