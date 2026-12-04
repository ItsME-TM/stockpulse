// Whale footprints (pure): unusual price/volume activity in a stock where an investor you follow holds a stake, or in a
// stock tied to one of theirs (same business group, shared directors, shared big owner). Public data only: the CSE does
// not show who bought, so this says "their stock is moving unusually", never "they are buying".
import { formatNumber } from '@/lib/db/queries';
import { connectionsFor, ConnectionInputs, LinkKind } from '@/lib/connections/connections';

// Ties that mean real common control or ownership; sector peers and price correlation are not enough.
const TIE_KINDS: LinkKind[] = ['group', 'directors', 'owners'];
const MAX_TIES_PER_STOCK = 3;

export interface FootprintSignal {
  stockId: number;
  symbol: string;
  label: string; // "Volume spike", "Steady buying" ...
  noNews: boolean; // the scanner found no announcement or news explaining it
}

export interface WhaleStake {
  whaleName: string;
  stockId: number;
  symbol: string;
  pct: number | null;
  asOf: string; // date of the top-20 list
}

export interface Footprint {
  stockId: number;
  symbol: string;
  labels: string[];
  noNews: boolean;
  ties: string[]; // "W.D.D. Perera holds 12.50% (top-20 list of 2026-09-30)"
  direct: boolean; // a followed investor holds this stock itself
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function stakeText(stake: WhaleStake): string {
  const size = stake.pct === null ? 'is a top-20 holder' : `holds ${formatNumber(stake.pct)}%`;
  return `${stake.whaleName} ${size} (top-20 list of ${stake.asOf})`;
}

// One entry per flagged stock, with every signal it had, and why it matters to the investors you follow.
function signalsByStock(signals: FootprintSignal[]): Map<number, FootprintSignal[]> {
  const grouped = new Map<number, FootprintSignal[]>();
  for (const signal of signals) grouped.set(signal.stockId, [...(grouped.get(signal.stockId) ?? []), signal]);
  return grouped;
}

function stakesByStock(stakes: WhaleStake[]): Map<number, WhaleStake[]> {
  const grouped = new Map<number, WhaleStake[]>();
  for (const stake of stakes) grouped.set(stake.stockId, [...(grouped.get(stake.stockId) ?? []), stake]);
  return grouped;
}

function indirectTies(stockId: number, stakes: Map<number, WhaleStake[]>, inputs: ConnectionInputs): string[] {
  const ties: string[] = [];
  for (const group of connectionsFor(stockId, inputs)) {
    if (!TIE_KINDS.includes(group.kind)) continue;
    for (const link of group.links) {
      for (const stake of stakes.get(link.stockId) ?? []) {
        ties.push(`tied to ${shortSymbol(link.symbol)} (${group.label.toLowerCase()}), where ${stakeText(stake)}`);
      }
    }
  }
  return Array.from(new Set(ties));
}

export function findWhaleFootprints(signals: FootprintSignal[], stakes: WhaleStake[], inputs: ConnectionInputs): Footprint[] {
  if (signals.length === 0 || stakes.length === 0) return [];
  const stakeMap = stakesByStock(stakes);
  const footprints: Footprint[] = [];

  for (const [stockId, stockSignals] of signalsByStock(signals)) {
    const directStakes = stakeMap.get(stockId) ?? [];
    const ties = directStakes.length > 0 ? directStakes.map(stakeText) : indirectTies(stockId, stakeMap, inputs);
    if (ties.length === 0) continue;
    footprints.push({
      stockId,
      symbol: stockSignals[0].symbol,
      labels: Array.from(new Set(stockSignals.map((signal) => signal.label))),
      noNews: stockSignals.some((signal) => signal.noNews),
      ties: ties.slice(0, MAX_TIES_PER_STOCK),
      direct: directStakes.length > 0,
    });
  }
  // A stake in the stock itself is the stronger clue; then the quiet (no news) ones.
  return footprints.sort((a, b) => Number(b.direct) - Number(a.direct) || Number(b.noNews) - Number(a.noNews) || a.symbol.localeCompare(b.symbol));
}

export function footprintLine(footprint: Footprint): string {
  const what = footprint.labels.join(' + ').toLowerCase();
  const quiet = footprint.noNews ? ' with no news to explain it' : '';
  return `${shortSymbol(footprint.symbol)}: ${what}${quiet}. ${footprint.ties.join('; ')}.`;
}

export const FOOTPRINT_NOTE = 'The CSE does not show who bought: these are clues to research, not proof that they are trading.';
