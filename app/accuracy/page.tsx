// Accuracy page (/accuracy): how past signals did (a chart by signal, then hit rates by signal, confidence, stock), the AI replay and how the scores tune themselves.
import { SupabaseClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber } from '@/lib/db/queries';
import { holdBandPct } from '@/lib/scoring/scores';
import { confidenceBucket, gradeVsMarket, groupBy, GroupStats, groupStats, OutcomeRow } from '@/lib/scoring/accuracy';
import { loadAiSimulation } from '@/lib/scoring/simulate-load';
import { AiSimulationCard } from '@/components/AiSimulationCard';
import { CalibrationCard } from '@/components/CalibrationCard';
import { AccuracyChart } from '@/components/AccuracyChart';
import { loadCalibration } from '@/lib/scoring/calibration-store';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Accuracy' };

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

function StatsTable({ title, rows }: { title: string; rows: GroupStats[] }) {
  return (
    <section className="card">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="table-scroll">
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Group</th>
              <th className="table-cell">Signals</th>
              <th className="table-cell">Hit rate 5d</th>
              <th className="table-cell">Avg return 5d</th>
              <th className="table-cell">ASPI 5d</th>
              <th className="table-cell">Hit rate 20d</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="row-hover">
                <td className="table-cell">{row.label}</td>
                <td className="table-cell">{row.count}</td>
                <td className="table-cell">{row.hitRate5d !== null ? `${row.hitRate5d}%` : '-'}</td>
                <td className="table-cell">{formatNumber(row.avgReturn5d)}%</td>
                <td className="table-cell">{formatNumber(row.avgAspi5d)}%</td>
                <td className="table-cell">{row.hitRate20d !== null ? `${row.hitRate20d}%` : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// All scored signals, in pages: Supabase returns at most 1000 rows per request.
async function loadOutcomes(client: SupabaseClient): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await client
      .from('prediction_outcomes')
      .select('analysis_id, ret_5d, ret_20d, aspi_ret_5d, hit_5d, hit_20d, stock_analysis(signal, confidence, model, atr:inputs_snapshot->indicators->atr14, close:inputs_snapshot->price->last_close, stocks(symbol))')
      .order('analysis_id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) throw new Error(`Loading scored signals failed: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return rows;
}

export default async function AccuracyPage() {
  const { client } = await getCurrentUser();
  const [data, simulation, calibration] = await Promise.all([
    loadOutcomes(client),
    loadAiSimulation(),
    loadCalibration(client),
  ]);

  const rows: OutcomeRow[] = data
    .map((row) => {
      const analysis = Array.isArray(row.stock_analysis) ? row.stock_analysis[0] : row.stock_analysis;
      const stock = analysis ? (Array.isArray(analysis.stocks) ? analysis.stocks[0] : analysis.stocks) : null;
      if (!analysis) return null;
      const outcome: OutcomeRow = {
        signal: analysis.signal,
        confidence: analysis.confidence,
        model: analysis.model,
        symbol: stock?.symbol ?? '?',
        ret_5d: row.ret_5d === null ? null : Number(row.ret_5d),
        ret_20d: row.ret_20d === null ? null : Number(row.ret_20d),
        aspi_ret_5d: row.aspi_ret_5d === null ? null : Number(row.aspi_ret_5d),
        hit_5d: row.hit_5d,
        hit_20d: row.hit_20d,
      };
      return gradeVsMarket(outcome, holdBandPct(numberOrNull(analysis.atr), numberOrNull(analysis.close), 5));
    })
    .filter((row): row is OutcomeRow => row !== null);

  const signalOrder = ['STRONG_BUY', 'BUY', 'HOLD', 'SELL', 'STRONG_SELL'];
  const bySignal = groupBy(rows, (row) => row.signal).sort((a, b) => signalOrder.indexOf(a.label) - signalOrder.indexOf(b.label));

  return (
    <div className="space-y-6">
      <h1 className="page-title">Accuracy scorecard</h1>
      <p className="text-sm muted">
        Compares each past signal with what the price did afterwards. Signals are graded against the market (ASPI): BUY is a hit if the stock beat the ASPI, SELL if it did worse, HOLD if it stayed close to the ASPI (within a band set by the stock's own volatility, about 2-10%). Dividends count as part of the return and splits are undone, so an XD day does not look like a loss. Let the system run for
        4-6 weeks before trusting these numbers.
      </p>
      {rows.length > 0 && <AccuracyChart rows={bySignal} title="Signal accuracy at a glance" />}
      <AiSimulationCard result={simulation} />
      <CalibrationCard calibration={calibration} updatedAt={calibration.updatedAt} />
      {rows.length === 0 ? (
        <p className="card text-sm muted">No evaluated signals yet. The evaluate job scores signals once they are 1, 5 and 20 trading days old.</p>
      ) : (
        <>
          <StatsTable title="Overall" rows={[groupStats('All signals', rows)]} />
          <StatsTable title="By signal" rows={bySignal} />
          <StatsTable title="Calibration (do confident signals do better?)" rows={groupBy(rows, (row) => confidenceBucket(row.confidence))} />
          <StatsTable title="By stock" rows={groupBy(rows, (row) => row.symbol)} />
          <StatsTable title="By model" rows={groupBy(rows, (row) => row.model ?? 'unknown')} />
        </>
      )}
    </div>
  );
}
