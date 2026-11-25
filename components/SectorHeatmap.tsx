import { formatNumber, formatPercent } from '@/lib/db/queries';
import { heatStep, HeatStep, PERIODS, SectorMove } from '@/lib/market/sectors';

// Diverging: blue = up, orange = down, grey = flat. The value is always printed, so colour is never the only cue.
const STEP_STYLES: Record<HeatStep, string> = {
  [-3]: 'bg-orange-300 dark:bg-orange-800',
  [-2]: 'bg-orange-200 dark:bg-orange-900',
  [-1]: 'bg-orange-100 dark:bg-orange-950',
  0: 'bg-gray-100 dark:bg-gray-800',
  1: 'bg-blue-100 dark:bg-blue-950',
  2: 'bg-blue-200 dark:bg-blue-900',
  3: 'bg-blue-300 dark:bg-blue-800',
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

// Which sectors money is moving into and out of: the median stock in each sector over three periods.
export function SectorHeatmap({ moves, asOf }: { moves: SectorMove[]; asOf: string | null }) {
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Sector moves{asOf ? ` (to ${asOf})` : ''}</h2>
        <p className="text-sm muted">
          The typical (median) stock in each sector, sorted by the last month. Sectors rising over all three periods have momentum; a sector
          falling for months while one of your stocks holds up is worth a second look. Your sectors are marked.
        </p>
      </div>
      {moves.length === 0 ? (
        <p className="text-sm muted">Needs a few weeks of prices and sectors (Admin: Backfill history, Sync sectors).</p>
      ) : (
        <div className="overflow-x-auto">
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
                  <td className="table-cell">
                    <span className="font-medium">{move.sector}</span>
                    {move.isYours && <span className="ml-1 text-xs muted">(yours)</span>}
                    <span className="block text-xs muted">{move.stocks} stocks</span>
                  </td>
                  {PERIODS.map((period) => {
                    const change = move.changes[period.key];
                    return (
                      <td key={period.key} className={`table-cell rounded text-right font-medium ${STEP_STYLES[heatStep(change)]}`}>
                        {formatPercent(change)}
                      </td>
                    );
                  })}
                  <td className="table-cell text-right">{move.risingShare === null ? '-' : `${formatNumber(move.risingShare, 0)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 text-xs muted" aria-label="Colour legend">
        {LEGEND.map((item) => (
          <span key={item.step} className={`rounded px-2 py-0.5 text-[color:var(--ink)] ${STEP_STYLES[item.step]}`}>
            {item.label}
          </span>
        ))}
      </div>
    </section>
  );
}
