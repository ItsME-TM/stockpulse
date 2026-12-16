// Card (Market page): market breadth, i.e. how many stocks rose vs fell, how many are above their 50/200-day averages,
// new 52-week highs vs lows, and turnover vs its usual level. Shows what the ASPI alone can hide.
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { MarketBreadth } from '@/lib/market/breadth';
import { TimeChart, TimeLegend, TimePanel, TimePoint } from './TimeChart';

// Dataviz palette slots (dark steps), checked on the card; each panel has its own scale and title.
const BREADTH_PANELS: TimePanel[] = [
  { title: 'ASPI', kind: 'lines', format: 'integer', height: 70, series: [{ key: 'aspi', label: 'ASPI', color: '#00a888' }] },
  {
    title: 'Advance-decline line',
    kind: 'lines',
    format: 'integer',
    height: 80,
    zeroLine: true,
    series: [{ key: 'advanceDecline', label: 'Advance-decline', color: '#338ced' }],
  },
  { title: 'Stocks above their 50-day average', kind: 'lines', format: 'pct', height: 60, range: [0, 100], series: [{ key: 'above50Pct', label: 'Above 50-day avg', color: '#e76624' }] },
];

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <div className="stat-label">{label}</div>
      <div className="stat-value !text-lg">{value}</div>
      {note && <div className="text-xs muted">{note}</div>}
    </div>
  );
}

function pct(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 0)}%`;
}

function signedPct(value: number | null): string {
  if (value === null) return '';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, 0)}% vs 20-day average`;
}

export function BreadthCard({ breadth }: { breadth: MarketBreadth | null }) {
  if (!breadth) {
    return (
      <section className="card space-y-1">
        <h2 className="font-semibold">Market breadth</h2>
        <p className="text-sm muted">Needs the price history of every stock: run Admin → Price history, all stocks (backtest) until it shows remaining 0.</p>
      </section>
    );
  }
  const moved = breadth.rising + breadth.falling;
  const risingWidth = moved > 0 ? (breadth.rising / moved) * 100 : 50;
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">Market breadth ({breadth.date})</h2>
        <p className="text-sm">{breadth.verdict}</p>
      </div>

      <div>
        <div className="flex justify-between text-xs">
          <span className="text-up">{breadth.rising} rose</span>
          <span className="muted">{breadth.unchanged} unchanged · {breadth.traded} traded</span>
          <span className="text-down">{breadth.falling} fell</span>
        </div>
        <div className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${breadth.rising} stocks rose and ${breadth.falling} fell`}>
          <div className="h-2 rounded-l-full bg-up" style={{ width: `${risingWidth}%` }} />
          <div className="h-2 flex-1 rounded-r-full bg-down" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {breadth.aboveAverage.map((count) => (
          <Figure key={count.days} label={`Above ${count.days}-day average`} value={pct(count.pct)} note={`${count.above} of ${count.counted} stocks`} />
        ))}
        <Figure label="New 52-week highs / lows" value={`${breadth.newHighs} / ${breadth.newLows}`} />
        <Figure label="Turnover" value={breadth.turnoverRs === null ? '-' : formatRupeesShort(breadth.turnoverRs)} note={signedPct(breadth.turnoverVsAveragePct)} />
      </div>

      {(breadth.history ?? []).length > 1 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Last {breadth.history.length} trading days</h3>
          <TimeLegend panels={BREADTH_PANELS} />
          <TimeChart
            points={breadth.history.map((day) => ({ ...day }) as TimePoint)}
            panels={BREADTH_PANELS}
            ariaLabel="ASPI, advance-decline line and share of stocks above their 50-day average"
            fullTitle="Market breadth"
          />
          <p className="text-xs muted">
            The advance-decline line is a running total of rising minus falling stocks. When the ASPI climbs but this line falls, the rise rests on a few big stocks and tends to be fragile.
          </p>
        </div>
      )}

      <p className="text-xs muted">
        Prices adjusted for recorded splits and bonus issues. More stocks above their 200-day average means more shares are in long-term
        uptrends. A rising ASPI with most stocks falling usually means a few heavy shares are carrying the index.
      </p>
    </section>
  );
}
