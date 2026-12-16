'use client';

import { useMemo, useState } from 'react';
import { ChartFullView, ChoiceChips, FilterChip, FilterGroup } from '@/components/ChartFullView';
import { arrangeSectors, heatStep, type HeatStep, PERIODS, type SectorDirection, type SectorMove, type SectorSort } from '@/lib/market/sectors';

// Diverging: blue = up, orange = down, grey = flat. The value is always printed, so colour is never the only cue.
const STEP_STYLES: Record<HeatStep, string> = {
  [-3]: 'bg-orange-500/60',
  [-2]: 'bg-orange-500/35',
  [-1]: 'bg-orange-500/15',
  0: 'bg-slate-500/10',
  1: 'bg-blue-500/15',
  2: 'bg-blue-500/35',
  3: 'bg-blue-500/60',
};

const LEGEND: { step: HeatStep; label: string }[] = [
  { step: -3, label: '-8% or more' },
  { step: -2, label: '-4%' },
  { step: -1, label: '-1%' },
  { step: 0, label: 'flat' },
  { step: 1, label: '+1%' },
  { step: 2, label: '+4%' },
  { step: 3, label: '+8% or more' },
];

// Same output as formatNumber / formatPercent in lib/db/queries (kept here so this client file doesn't load the database code).
function formatFixed(value: number, digits: number): string {
  return value.toLocaleString('en-LK', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function formatChange(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '-';
  return `${value > 0 ? '+' : ''}${formatFixed(value, 2)}%`;
}

const SORT_OPTIONS: { key: SectorSort; label: string }[] = [
  ...PERIODS.map((period) => ({ key: period.key as SectorSort, label: period.label })),
  { key: 'rising', label: 'Rising share' },
  { key: 'name', label: 'Name' },
];

const DIRECTION_OPTIONS: { key: SectorDirection; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'up', label: 'Up' },
  { key: 'down', label: 'Down' },
];

export function SectorTable({ moves, big = false }: { moves: SectorMove[]; big?: boolean }) {
  const cell = big ? 'table-cell !py-2.5 text-base' : 'table-cell';
  return (
    <div className="table-scroll">
      <table className="w-full border-separate" style={{ borderSpacing: '2px' }}>
        <thead>
          <tr className="text-xs muted">
            <th className="table-cell">Sector</th>
            {PERIODS.map((period) => (
              <th key={period.key} className="table-cell text-right">
                {period.label}
              </th>
            ))}
            <th className="table-cell text-right" title="Share of the sector's stocks that rose over the last month">
              Rising (1 month)
            </th>
          </tr>
        </thead>
        <tbody>
          {moves.map((move) => (
            <tr key={move.sector}>
              <td className={cell}>
                <span className="font-medium">{move.sector}</span>
                {move.isYours && <span className="ml-1 text-xs muted">(yours)</span>}
                <span className="block text-xs muted">{move.stocks} stocks</span>
              </td>
              {PERIODS.map((period) => {
                const change = move.changes[period.key];
                return (
                  <td key={period.key} className={`${cell} rounded text-right font-medium ${STEP_STYLES[heatStep(change)]}`}>
                    {formatChange(change)}
                  </td>
                );
              })}
              <td className={`${cell} text-right`}>{move.risingShare === null ? '-' : `${formatFixed(move.risingShare, 0)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SectorLegend() {
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs muted" aria-label="Colour legend">
      {LEGEND.map((item) => (
        <span key={item.step} className={`rounded px-2 py-0.5 text-[color:var(--ink)] ${STEP_STYLES[item.step]}`}>
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function SectorFullView({ moves, asOf }: { moves: SectorMove[]; asOf: string | null }) {
  const [sort, setSort] = useState<SectorSort>('month');
  const [direction, setDirection] = useState<SectorDirection>('all');
  const [onlyYours, setOnlyYours] = useState(false);
  const hasYours = moves.some((move) => move.isYours);
  const shown = useMemo(() => arrangeSectors(moves, sort, direction, onlyYours), [moves, sort, direction, onlyYours]);
  const periodLabel = sort === 'rising' || sort === 'name' ? '1 month' : PERIODS.find((period) => period.key === sort)?.label;

  return (
    <ChartFullView
      title={`Sector moves${asOf ? ` (to ${asOf})` : ''}`}
      hint={`${shown.length} of ${moves.length} sectors${direction === 'all' ? '' : `, ${direction} over ${periodLabel}`}`}
      controls={
        <>
          <ChoiceChips label="Sort by" options={SORT_OPTIONS} value={sort} onChange={setSort} />
          <ChoiceChips label="Moving" options={DIRECTION_OPTIONS} value={direction} onChange={setDirection} />
          {hasYours && (
            <FilterGroup label="Sectors">
              <FilterChip on={onlyYours} onClick={() => setOnlyYours((on) => !on)}>
                Only yours
              </FilterChip>
            </FilterGroup>
          )}
        </>
      }
    >
      {shown.length === 0 ? <p className="text-sm muted">No sectors match these filters.</p> : <SectorTable moves={shown} big />}
      <SectorLegend />
    </ChartFullView>
  );
}
