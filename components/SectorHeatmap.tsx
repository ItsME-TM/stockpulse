import { SectorFullView, SectorLegend, SectorTable } from '@/components/SectorMoves';
import type { SectorMove } from '@/lib/market/sectors';

// Which sectors money is moving into and out of: the median stock in each sector over three periods.
export function SectorHeatmap({ moves, asOf }: { moves: SectorMove[]; asOf: string | null }) {
  return (
    <section className="card space-y-3">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-semibold">Sector moves{asOf ? ` (to ${asOf})` : ''}</h2>
          {moves.length > 1 && <SectorFullView moves={moves} asOf={asOf} />}
        </div>
        <p className="text-sm muted">
          The typical (median) stock in each sector, sorted by the last month. Sectors rising over all three periods have momentum; a sector
          falling for months while one of your stocks holds up is worth a second look. Your sectors are marked.
        </p>
      </div>
      {moves.length === 0 ? (
        <p className="text-sm muted">Needs a few weeks of prices and sectors (Admin: Backfill history, Sync sectors).</p>
      ) : (
        <SectorTable moves={moves} />
      )}
      <SectorLegend />
    </section>
  );
}
