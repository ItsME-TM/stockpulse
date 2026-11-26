// Card: daily foreign buying minus selling on the CSE, as small bars.
import { formatNumber } from '@/lib/db/queries';
import { flowSentence, FlowDay, summariseFlows } from '@/lib/market/flows';

export interface MarketDayRow {
  trade_date: string;
  foreign_net: number | null;
  foreign_purchase: number | null;
  foreign_sales: number | null;
  market_per: number | null;
  market_pbv: number | null;
  market_dy: number | null;
}

const BAR_AREA_PX = 48; // height of each half (buying above the line, selling below)

// Foreign investors' daily net buying (blue, above the line) or selling (orange, below), newest on the right.
// Blue/orange is the app's colour-blind-safe pair; each bar also has a tooltip with the exact figure.
export function ForeignFlowCard({ days }: { days: MarketDayRow[] }) {
  const oldestFirst = [...days].reverse();
  const flowDays: FlowDay[] = oldestFirst.filter((day) => day.foreign_net !== null).map((day) => ({ date: day.trade_date, net: Number(day.foreign_net) }));
  const latest = days[0];
  const biggest = Math.max(1, ...flowDays.map((day) => Math.abs(day.net)));
  const summary = summariseFlows(flowDays);

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Foreign investors</h2>
        <p className="text-sm muted">Whole-market foreign buying minus selling each day (CSE does not publish it per stock).</p>
      </div>
      {flowDays.length === 0 && <p className="text-sm muted">No data yet: it is saved every trading day from now on by the market-data job.</p>}
      {flowDays.length > 0 && (
        <>
          <div className="flex items-center gap-1" role="img" aria-label="Daily foreign net buying and selling">
            {flowDays.map((day) => {
              const height = Math.max(2, (Math.abs(day.net) / biggest) * BAR_AREA_PX);
              const buying = day.net >= 0;
              return (
                <div key={day.date} className="flex flex-1 flex-col" title={`${day.date}: net ${buying ? 'bought' : 'sold'} Rs ${formatNumber(Math.abs(day.net) / 1e6, 0)} mn`}>
                  <div className="flex flex-col justify-end" style={{ height: BAR_AREA_PX }}>
                    {buying && <div className="rounded-t bg-blue-600 transition-all duration-700" style={{ height }} />}
                  </div>
                  <div style={{ height: 1, background: 'var(--muted)' }} />
                  <div style={{ height: BAR_AREA_PX }}>{!buying && <div className="rounded-b bg-orange-500 transition-all duration-700" style={{ height }} />}</div>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-xs muted">
            <span>{flowDays[0].date}</span>
            <span>Blue = net buying · orange = net selling</span>
            <span>{flowDays[flowDays.length - 1].date}</span>
          </div>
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
