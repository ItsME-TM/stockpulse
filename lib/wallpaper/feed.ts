// What the Horizon desktop wallpaper shows (pure): the index, breadth, top movers, your stocks and how world prices
// reach CSE sectors. Percentages only: no share counts, rupee values or cost prices leave the app.
import { CommodityTrend } from '@/lib/commodities/trend';
import { findImpact, normalizeSector, SECTOR } from '@/lib/macro/factors';

export const MOVERS = 10;
const WORLD_CODES: Record<string, string> = { brent: 'Oil', propane: 'Gas', gold: 'Gold', usd_lkr: 'Dollar', wheat: 'Wheat' };
const HILL_DAYS = 30;

// Sectors on the right of the "how our market reacts" lines. Finance is banks and finance companies together.
const REACTING: { name: string; sectors: string[] }[] = [
  { name: 'Transport', sectors: [SECTOR.transport] },
  { name: 'Power', sectors: [SECTOR.utilities] },
  { name: 'Finance', sectors: [SECTOR.diversifiedFinancials, SECTOR.banks] },
  { name: 'Hotels', sectors: [SECTOR.consumerServices] },
  { name: 'Apparel', sectors: [SECTOR.apparel] },
  { name: 'Vehicles', sectors: [SECTOR.autos] },
  { name: 'Food', sectors: [SECTOR.foodBeverage] },
];

export interface Quote {
  symbol: string;
  sector: string | null;
  changePct: number;
}

export interface FeedInput {
  asOf: string; // ISO time the prices were read
  live: boolean; // the market is open and these are today's live prices
  index: { value: number; changePct: number | null } | null;
  indexHistory: number[]; // daily ASPI closes, oldest first
  quotes: Quote[];
  mine: { symbol: string; signal: string | null; weight: number }[]; // weight = shares x price, used only for the average
  trends: CommodityTrend[];
  mood: string | null;
  foreignNet: number | null;
}

export function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function round(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}

// Median, like the sector heatmap: one thinly traded stock doubling would distort an average.
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export function buildWallpaperFeed(input: FeedInput) {
  const { quotes } = input;
  const mover = (quote: Quote) => ({ symbol: shortSymbol(quote.symbol), changePct: round(quote.changePct) });
  const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]));

  const mine = [...input.mine]
    .sort((a, b) => b.weight - a.weight)
    .map((stock) => ({ symbol: shortSymbol(stock.symbol), signal: stock.signal, changePct: bySymbol.get(stock.symbol)?.changePct ?? null, weight: stock.weight }));
  // What your holdings did today: today's value against yesterday's.
  let today = 0;
  let before = 0;
  for (const stock of mine) {
    if (stock.changePct === null || stock.changePct <= -100) continue;
    today += stock.weight;
    before += stock.weight / (1 + stock.changePct / 100);
  }

  const world = input.trends.filter((trend) => trend.commodity.code in WORLD_CODES && trend.latest !== null);
  const links: { from: string; to: string; effect: 1 | -1; strength: number }[] = [];
  for (const trend of world) {
    if (!trend.commodity.factorKey || trend.direction === 0) continue; // a steady price has no line
    for (const { name, sectors } of REACTING) {
      const impact = sectors.map((sector) => findImpact(trend.commodity.factorKey!, sector)).find(Boolean);
      if (impact) links.push({ from: WORLD_CODES[trend.commodity.code], to: name, effect: (impact.effect * trend.direction) as 1 | -1, strength: impact.strength });
    }
  }

  return {
    version: 1,
    asOf: input.asOf,
    live: input.live,
    index: input.index && {
      value: round(input.index.value),
      changePct: input.index.changePct === null ? null : round(input.index.changePct),
      history: input.indexHistory.slice(-HILL_DAYS).map((value) => round(value)),
    },
    breadth: {
      rising: quotes.filter((quote) => quote.changePct > 0).length,
      falling: quotes.filter((quote) => quote.changePct < 0).length,
      unchanged: quotes.filter((quote) => quote.changePct === 0).length,
    },
    rising: quotes.filter((quote) => quote.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, MOVERS).map(mover),
    falling: quotes.filter((quote) => quote.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, MOVERS).map(mover),
    mine: mine.map(({ symbol, signal, changePct }) => ({ symbol, signal, changePct: changePct === null ? null : round(changePct) })),
    mineChangePct: before > 0 ? round((today / before - 1) * 100) : null,
    world: Object.keys(WORLD_CODES).flatMap((code) => {
      const trend = world.find((entry) => entry.commodity.code === code);
      if (!trend) return [];
      return [{
        name: WORLD_CODES[code],
        change1dPct: trend.change1dPct === null ? null : round(trend.change1dPct),
        change20dPct: trend.change20dPct === null ? null : round(trend.change20dPct),
        history: trend.points.slice(-HILL_DAYS).map((point) => round(point.close, 4)),
      }];
    }),
    sectors: REACTING.map(({ name, sectors }) => {
      const keys = new Set(sectors.map(normalizeSector));
      const change = median(quotes.filter((quote) => quote.sector && keys.has(normalizeSector(quote.sector))).map((quote) => quote.changePct));
      return { name, changePct: change === null ? null : round(change) };
    }),
    links,
    mood: input.mood,
    foreignBuying: input.foreignNet === null ? null : input.foreignNet >= 0,
  };
}
