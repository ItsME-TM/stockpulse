// Card: daily foreign buying minus selling on the CSE (bars), the running total over the period, and the ASPI for context.
import { formatNumber } from '@/lib/db/queries';
import { flowSentence, FlowDay, summariseFlows } from '@/lib/market/flows';
import { TimeChart, TimeLegend, TimePanel, TimePoint } from './TimeChart';

export interface MarketDayRow {
  trade_date: string;
  foreign_net: number | null;
  foreign_purchase: number | null;
  foreign_sales: number | null;
  market_per: number | null;
  market_pbv: number | null;
  market_dy: number | null;
}

// Blue / orange: categorical slots 1 and 2 of the dataviz palette, checked on the dark card; the tooltip also says
// "bought" or "sold", so the direction never rests on colour alone.
const BUY_COLOR = '#338ced';
const SELL_COLOR = '#e76624';
const TOTAL_COLOR = '#9887ef';
const ASPI_COLOR = '#00a888';

const PANELS: TimePanel[] = [
  {
    title: 'Each day',
    kind: 'bars',
    format: 'rupeesShort',
    height: 110,
    series: [{ key: 'net', label: 'Each day', color: BUY_COLOR }],
    signColors: { positive: BUY_COLOR, negative: SELL_COLOR, positiveLabel: 'Net bought', negativeLabel: 'Net sold' },
  },
  { title: 'Running total over the period', kind: 'lines', format: 'rupeesShort', height: 70, zeroLine: true, series: [{ key: 'total', label: 'Running total', color: TOTAL_COLOR, runningTotalOf: 'net' }] },
  { title: 'ASPI', kind: 'lines', format: 'integer', height: 60, series: [{ key: 'aspi', label: 'ASPI', color: ASPI_COLOR }] },
];

export function ForeignFlowCard({ days, aspi = [] }: { days: MarketDayRow[]; aspi?: [string, number][] }) {
  const oldestFirst = [...days].reverse();
  const flowDays: FlowDay[] = oldestFirst.filter((day) => day.foreign_net !== null).map((day) => ({ date: day.trade_date, net: Number(day.foreign_net) }));
  const latest = days[0];
  const summary = summariseFlows(flowDays);
  const aspiByDate = new Map(aspi);
  let running = 0;
  const points: TimePoint[] = flowDays.map((day) => {
    running += day.net;
    return { date: day.date, net: day.net, total: running, aspi: aspiByDate.get(day.date) ?? null };
  });
  const panels = aspi.length > 0 ? PANELS : PANELS.slice(0, 2);

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Foreign investors</h2>
        <p className="text-sm muted">Whole-market foreign buying minus selling each day (CSE does not publish it per stock).</p>
      </div>
      {flowDays.length === 0 && <p className="text-sm muted">No data yet: it is saved every trading day from now on by the market-data job.</p>}
      {flowDays.length > 0 && (
        <>
          <TimeLegend panels={panels} />
          <TimeChart points={points} panels={panels} ariaLabel="Daily foreign net buying and selling, running total and the ASPI" fullTitle="Foreign investors" />
          <p className="text-sm">{flowSentence(summary)}</p>
        </>
      )}
      {latest && (latest.market_per !== null || latest.market_pbv !== null) && (
        <p className="text-xs muted">
          Whole market on {latest.trade_date}: P/E {formatNumber(latest.market_per, 1)} · P/BV {formatNumber(latest.market_pbv, 2)} · dividend yield{' '}
          {formatNumber(latest.market_dy, 2)}%
        </p>
      )}
    </section>
  );
}
