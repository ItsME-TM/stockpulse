// Stock page chart: how the biggest holders' stakes changed across the company's published top-20 lists.
import type { HolderHistory } from '@/lib/whales/history';
import { TimeChart, TimeLegend, TimePanel } from './TimeChart';

// Dataviz categorical slots 1-5 (dark steps), in fixed order: the biggest holder today is always slot 1.
const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];

function shortName(name: string): string {
  return name.length > 28 ? `${name.slice(0, 27)}…` : name;
}

export function HolderHistoryChart({ history }: { history: HolderHistory | null }) {
  if (!history) return null;
  const panels: TimePanel[] = [
    {
      title: '% of the company',
      kind: 'lines',
      format: 'pct',
      height: 150,
      series: history.holders.map((holder, index) => ({ key: holder.key, label: shortName(holder.name), color: COLORS[index] })),
    },
  ];
  const movers = history.holders
    .filter((holder) => holder.latestPct !== null && holder.firstPct !== null && Math.abs((holder.latestPct ?? 0) - (holder.firstPct ?? 0)) >= 0.5)
    .map((holder) => `${shortName(holder.name)} ${(holder.latestPct ?? 0) > (holder.firstPct ?? 0) ? 'added' : 'cut'} ${Math.abs((holder.latestPct ?? 0) - (holder.firstPct ?? 0)).toFixed(1)} points`);

  return (
    <section className="card space-y-2">
      <div>
        <h2 className="font-semibold">Big holders over time</h2>
        <p className="text-xs muted">
          Today&apos;s five biggest holders across the {history.dates.length} top-20 lists we have ({history.dates[0]} to {history.dates[history.dates.length - 1]}). A gap
          means the holder was not in the top 20 then.
        </p>
      </div>
      <TimeLegend panels={panels} />
      <TimeChart points={history.points} panels={panels} ariaLabel="Biggest holders' share of the company over time" fullTitle="Big holders over time" />
      {movers.length > 0 && <p className="text-sm">Since the first list: {movers.join('; ')}.</p>}
    </section>
  );
}
