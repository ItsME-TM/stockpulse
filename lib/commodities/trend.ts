// Pure functions: commodity price history in, trend and per-stock effects out.
import { Commodity, isMonthly } from './catalogue';
import { findImpact, getFactor } from '@/lib/macro/factors';
import { exposureLabel } from '@/lib/macro/exposure';

export interface PricePoint {
  date: string; // YYYY-MM-DD
  close: number;
}

export interface CommodityTrend {
  commodity: Commodity;
  latest: number | null;
  latestDate: string | null;
  change1dPct: number | null; // null for monthly prices
  change20dPct: number | null; // the trend window: 20 trading days, or one month for monthly prices
  direction: 1 | -1 | 0; // 0 = steady (move smaller than the commodity's threshold)
  points: PricePoint[];
}

export const TREND_LOOKBACK_POINTS = 20; // about one month of trading days
const MONTHLY_LOOKBACK_POINTS = 1; // monthly prices: this month against last month

// How the trend window reads in text: "20 days" for daily prices, "1 month" for monthly ones.
export function trendWindowLabel(commodity: Commodity): string {
  return isMonthly(commodity) ? '1 month' : '20 days';
}

function percentChange(from: number | undefined, to: number | undefined): number | null {
  if (from === undefined || to === undefined || from === 0) return null;
  return ((to - from) / from) * 100;
}

// points must be sorted oldest first.
export function commodityTrend(commodity: Commodity, points: PricePoint[]): CommodityTrend {
  const last = points.at(-1);
  const monthly = isMonthly(commodity);
  const change1dPct = monthly ? null : percentChange(points.at(-2)?.close, last?.close);
  const lookback = monthly ? MONTHLY_LOOKBACK_POINTS : TREND_LOOKBACK_POINTS;
  const change20dPct = percentChange(points.at(-1 - lookback)?.close, last?.close);

  let direction: 1 | -1 | 0 = 0;
  if (change20dPct !== null && change20dPct >= commodity.trendThresholdPct) direction = 1;
  if (change20dPct !== null && change20dPct <= -commodity.trendThresholdPct) direction = -1;

  return { commodity, latest: last?.close ?? null, latestDate: last?.date ?? null, change1dPct, change20dPct, direction, points };
}

export function trendWord(trend: CommodityTrend): string {
  if (trend.direction === 1) return 'Rising';
  if (trend.direction === -1) return 'Falling';
  return 'Steady';
}

// "Brent crude oil up 8.2% in 20 trading days to 86.36 USD per barrel" (used as the market_events title too).
export function trendSentence(trend: CommodityTrend): string {
  const { commodity } = trend;
  if (trend.latest === null || trend.change20dPct === null) return `${commodity.name}: not enough price history yet`;
  const move = trend.change20dPct >= 0 ? 'up' : 'down';
  const window = isMonthly(commodity) ? 'a month' : `${TREND_LOOKBACK_POINTS} trading days`;
  return `${commodity.name} ${move} ${Math.abs(trend.change20dPct).toFixed(1)}% in ${window} to ${formatPrice(trend.latest)} ${commodity.unit}`;
}

export function formatPrice(price: number): string {
  const decimals = price >= 10 ? 2 : 3; // small prices like 0.995 USD per gallon need the third digit
  return price.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

// Which sectors a commodity's current move helps or hurts (for the commodity card).
export interface SectorEffect {
  sector: string;
  effect: 1 | -1;
  why: string;
}

export function sectorEffects(trend: CommodityTrend): SectorEffect[] {
  if (!trend.commodity.factorKey || trend.direction === 0) return [];
  const factor = getFactor(trend.commodity.factorKey);
  if (!factor) return [];
  return factor.impacts.map((impact) => ({ sector: impact.sector, effect: (impact.effect * trend.direction) as 1 | -1, why: impact.why }));
}

export interface StockEffectItem {
  commodity: string;
  move: string; // "Rising (+8.2% in 20 days)"
  effect: 1 | -1;
  strength: number;
  why: string;
}

export interface StockEffect {
  score: number;
  label: string; // Tailwind / Headwind ... (same words as economy exposure)
  items: StockEffectItem[];
}

// How today's world price trends affect one stock (company override first, then its sector).
export function stockCommodityEffect(symbol: string, sector: string | null, trends: CommodityTrend[]): StockEffect {
  let score = 0;
  const items: StockEffectItem[] = [];
  const seenFactors = new Set<string>(); // wheat and sugar share one factor: count it once per direction

  for (const trend of trends) {
    const factorKey = trend.commodity.factorKey;
    if (!factorKey || trend.direction === 0 || trend.change20dPct === null) continue;
    const impact = findImpact(factorKey, sector, symbol);
    if (!impact) continue;

    const effect = (impact.effect * trend.direction) as 1 | -1;
    const sign = trend.change20dPct >= 0 ? '+' : '';
    items.push({
      commodity: trend.commodity.name,
      move: `${trendWord(trend)} (${sign}${trend.change20dPct.toFixed(1)}% in ${TREND_LOOKBACK_POINTS} days)`,
      effect,
      strength: impact.strength,
      why: impact.why,
    });

    const factorDirection = `${factorKey}:${trend.direction}`;
    if (seenFactors.has(factorDirection)) continue;
    seenFactors.add(factorDirection);
    score += effect * impact.strength;
  }

  items.sort((a, b) => b.strength - a.strength);
  return { score, label: exposureLabel(score), items };
}

