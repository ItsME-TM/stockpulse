// Card: "did following the AI pay?" A paper portfolio of BUY signals vs the ASPI and vs holding everything.
import ReturnsChart from '@/components/ReturnsChart';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { SimulationResult, simulationVerdict } from '@/lib/scoring/simulate';

const MIN_DAYS = 20; // fewer trading days than this says nothing yet

// "Did following the AI pay?": the signals replayed as a paper portfolio against the ASPI.
export function AiSimulationCard({ result }: { result: SimulationResult | null }) {
  const days = result ? result.points.length - 1 : 0;
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Did following the AI pay?</h2>
        <p className="text-sm muted">
          A paper portfolio that each day holds an equal amount of every stock the AI rated BUY or STRONG BUY the evening before, pays fees
          on what it changes, and holds cash when nothing is rated BUY. Compared with the ASPI and with simply holding every analysed stock.
        </p>
      </div>
      {!result || days < 1 ? (
        <p className="text-sm muted">Not enough signal history yet. This fills in as the analysis runs each evening.</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <div className="stat-label">Following the AI</div>
              <div className="stat-value">{formatPercent(result.aiPct)}</div>
              <p className="text-xs muted">fees cost {formatNumber(result.feesPct, 1)} points</p>
            </div>
            <div>
              <div className="stat-label">ASPI</div>
              <div className="stat-value">{formatPercent(result.aspiPct)}</div>
            </div>
            <div>
              <div className="stat-label">Every analysed stock</div>
              <div className="stat-value">{formatPercent(result.allPct)}</div>
            </div>
          </div>
          <p className="text-sm">{simulationVerdict(result)}</p>
          <ReturnsChart
            points={result.points.map((point) => ({ date: point.date, portfolioPct: point.aiPct, aspiPct: point.aspiPct, tbillPct: point.allPct }))}
            labels={{ portfolioPct: 'AI picks', aspiPct: 'ASPI', tbillPct: 'All analysed' }}
            ariaLabel="Following the AI signals compared with the ASPI and with holding every analysed stock"
          />
          <p className="text-xs muted">
            {days} trading days · invested on {formatNumber(result.daysInvestedPct, 0)}% of days · {formatNumber(result.averageHeld, 1)} stocks held on average.
            {days < MIN_DAYS ? ' Too short to judge: give it a few months.' : ''} Past results do not promise future ones.
          </p>
        </>
      )}
    </section>
  );
}
