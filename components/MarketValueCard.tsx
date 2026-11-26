// Card: is the market cheap or expensive vs its own history, and shares vs T-bills.
import { formatNumber } from '@/lib/db/queries';
import { MarketValuation, ValuationLevel } from '@/lib/market/valuation';

const LEVEL_STYLES: Record<ValuationLevel, { label: string; style: string }> = {
  cheap: { label: 'Cheap vs its history', style: 'tone-up' },
  middle: { label: 'Middle of its range', style: 'tone-neutral' },
  expensive: { label: 'Expensive vs its history', style: 'tone-down' },
  unknown: { label: 'Building history', style: 'tone-neutral' },
};

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="stat-label">{label}</div>
      <div className="stat-value !text-lg">{value}</div>
    </div>
  );
}

function pct(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}%`;
}

// "Is the market cheap?": the market P/E vs its own history, and what shares earn vs T-bills.
export function MarketValueCard({ valuation }: { valuation: MarketValuation }) {
  const level = LEVEL_STYLES[valuation.level];
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Is the market cheap?{valuation.date ? ` (${valuation.date})` : ''}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${level.style}`}>{level.label}</span>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure label="Market P/E" value={valuation.pe === null ? '-' : `${formatNumber(valuation.pe, 1)}x`} />
        <Figure label="Earnings yield" value={pct(valuation.earningsYieldPct)} />
        <Figure label="vs T-bill" value={valuation.premiumPts === null ? '-' : `${valuation.premiumPts >= 0 ? '+' : ''}${formatNumber(valuation.premiumPts, 1)} pts`} />
        <Figure label="Dividend yield" value={pct(valuation.dividendYieldPct)} />
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {valuation.sentences.map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
      <p className="text-xs muted">
        Earnings yield = 100 ÷ P/E: what the market earns each year on its price. A useful guide to how much to add, not a timing tool.
      </p>
    </section>
  );
}
