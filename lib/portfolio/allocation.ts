// Portfolio split for the allocation chart: share of value per sector and per stock, next to your target weights.

export interface AllocationInput {
  symbol: string;
  sector: string | null;
  value: number; // rupees at the last close
  targetPct: number | null; // your target weight (Risk page), null = none
}

export interface SectorSlice {
  sector: string;
  value: number;
  pct: number;
  targetPct: number | null; // sum of the targets of its stocks, null when none of them has one
  symbols: string[];
  colorIndex: number; // fixed per sector name, so a sector keeps its colour when values change
}

export interface StockSlice {
  symbol: string;
  sector: string;
  pct: number;
  targetPct: number | null;
}

export interface Allocation {
  total: number;
  sectors: SectorSlice[]; // biggest first, at most MAX_SECTORS (the rest folded into "Other")
  stocks: StockSlice[]; // biggest first
  hasTargets: boolean;
}

export const MAX_SECTORS = 7; // + "Other" = 8 colours, the size of the categorical palette
export const OTHER_SECTOR = 'Other';
const UNKNOWN_SECTOR = 'Unknown';

export function buildAllocation(holdings: AllocationInput[]): Allocation {
  const held = holdings.filter((holding) => holding.value > 0);
  const total = held.reduce((sum, holding) => sum + holding.value, 0);
  if (total <= 0) return { total: 0, sectors: [], stocks: [], hasTargets: false };

  const bySector = new Map<string, { value: number; target: number | null; symbols: string[] }>();
  for (const holding of held) {
    const sector = holding.sector && holding.sector.trim() ? holding.sector : UNKNOWN_SECTOR;
    const entry = bySector.get(sector) ?? { value: 0, target: null, symbols: [] };
    entry.value += holding.value;
    if (holding.targetPct !== null) entry.target = (entry.target ?? 0) + holding.targetPct;
    entry.symbols.push(holding.symbol);
    bySector.set(sector, entry);
  }

  const sorted = Array.from(bySector, ([sector, entry]) => ({ sector, ...entry })).sort((a, b) => b.value - a.value);
  const kept = sorted.length > MAX_SECTORS + 1 ? sorted.slice(0, MAX_SECTORS) : sorted;
  const folded = sorted.slice(kept.length);
  // Colour by name order (not by size), so two sectors don't swap colours when their values cross.
  const names = kept.map((entry) => entry.sector).sort((a, b) => a.localeCompare(b));
  const sectors: SectorSlice[] = kept.map((entry) => ({
    sector: entry.sector,
    value: entry.value,
    pct: (entry.value / total) * 100,
    targetPct: entry.target,
    symbols: entry.symbols,
    colorIndex: names.indexOf(entry.sector),
  }));
  if (folded.length > 0) {
    const value = folded.reduce((sum, entry) => sum + entry.value, 0);
    const targets = folded.filter((entry) => entry.target !== null);
    sectors.push({
      sector: OTHER_SECTOR,
      value,
      pct: (value / total) * 100,
      targetPct: targets.length > 0 ? targets.reduce((sum, entry) => sum + (entry.target ?? 0), 0) : null,
      symbols: folded.flatMap((entry) => entry.symbols),
      colorIndex: MAX_SECTORS,
    });
  }

  const stocks: StockSlice[] = held
    .map((holding) => ({
      symbol: holding.symbol,
      sector: holding.sector && holding.sector.trim() ? holding.sector : UNKNOWN_SECTOR,
      pct: (holding.value / total) * 100,
      targetPct: holding.targetPct,
    }))
    .sort((a, b) => b.pct - a.pct);

  return { total, sectors, stocks, hasTargets: held.some((holding) => holding.targetPct !== null) };
}
