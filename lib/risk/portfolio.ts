// Portfolio risk numbers for one investor: concentration, liquidity and market sensitivity. Pure: data in, numbers out.

export interface RiskPositionInput {
  stockId: number;
  symbol: string;
  name: string;
  sector: string | null;
  quantity: number;
  avgCost: number;
  price: number | null;
  beta: number | null;
  avgDailyVolume: number | null; // shares traded per day, last ~30 trading days
}

export interface RiskPosition extends RiskPositionInput {
  value: number; // at the latest price (cost if no price is known)
  weightPct: number;
  daysToSell: number | null;
  liquidity: LiquidityLevel;
}

export type LiquidityLevel = 'easy' | 'ok' | 'slow' | 'stuck' | 'unknown';

export interface SectorWeight {
  sector: string;
  value: number;
  weightPct: number;
  symbols: string[];
}

export interface PortfolioRisk {
  totalValue: number;
  positions: RiskPosition[]; // biggest first
  sectors: SectorWeight[]; // biggest first
  effectiveStocks: number | null; // 1 / sum of squared weights: "acts like N equal-sized stocks"
  beta: number | null; // value-weighted
  betaAssumedPct: number; // % of the value whose beta was unknown and taken as 1
  daysToSellAll: number | null; // the slowest holding decides
  warnings: string[];
}

// You can usually sell about a fifth of a day's normal volume without pushing the price down yourself.
export const SHARE_OF_DAILY_VOLUME = 0.2;
export const MAX_STOCK_WEIGHT_PCT = 20;
export const MAX_SECTOR_WEIGHT_PCT = 35;
const UNKNOWN_SECTOR = 'Unknown';
const MARKET_BETA = 1;

const LIQUIDITY_LIMITS: { level: LiquidityLevel; maxDays: number }[] = [
  { level: 'easy', maxDays: 1 },
  { level: 'ok', maxDays: 5 },
  { level: 'slow', maxDays: 20 },
];

export function liquidityLevel(daysToSell: number | null): LiquidityLevel {
  if (daysToSell === null) return 'unknown';
  const match = LIQUIDITY_LIMITS.find((limit) => daysToSell <= limit.maxDays);
  return match ? match.level : 'stuck';
}

export function daysToSell(quantity: number, avgDailyVolume: number | null): number | null {
  if (!avgDailyVolume || avgDailyVolume <= 0) return null;
  return quantity / (avgDailyVolume * SHARE_OF_DAILY_VOLUME);
}

function positionValue(input: RiskPositionInput): number {
  const price = input.price ?? input.avgCost;
  return price * input.quantity;
}

function groupBySector(positions: RiskPosition[], totalValue: number): SectorWeight[] {
  const bySector = new Map<string, SectorWeight>();
  for (const position of positions) {
    const sector = position.sector && position.sector !== UNKNOWN_SECTOR ? position.sector : UNKNOWN_SECTOR;
    const entry = bySector.get(sector) ?? { sector, value: 0, weightPct: 0, symbols: [] };
    entry.value += position.value;
    entry.symbols.push(position.symbol);
    bySector.set(sector, entry);
  }
  const sectors = Array.from(bySector.values());
  for (const sector of sectors) sector.weightPct = (sector.value / totalValue) * 100;
  return sectors.sort((a, b) => b.value - a.value);
}

function weightedBeta(positions: RiskPosition[]): { beta: number; assumedPct: number } {
  let beta = 0;
  let assumedPct = 0;
  for (const position of positions) {
    const known = position.beta !== null;
    beta += (position.weightPct / 100) * (known ? (position.beta as number) : MARKET_BETA);
    if (!known) assumedPct += position.weightPct;
  }
  return { beta, assumedPct };
}

function riskWarnings(positions: RiskPosition[], sectors: SectorWeight[], beta: number): string[] {
  const warnings: string[] = [];
  for (const position of positions) {
    if (position.weightPct > MAX_STOCK_WEIGHT_PCT) {
      warnings.push(`${position.symbol} is ${position.weightPct.toFixed(0)}% of your portfolio. One bad result from this company would hurt a lot; many investors keep one stock under ${MAX_STOCK_WEIGHT_PCT}%.`);
    }
  }
  for (const sector of sectors) {
    if (sector.sector !== UNKNOWN_SECTOR && sector.weightPct > MAX_SECTOR_WEIGHT_PCT) {
      warnings.push(`${sector.weightPct.toFixed(0)}% is in ${sector.sector} (${sector.symbols.join(', ')}). News that hits this sector hits most of your money at once.`);
    }
  }
  for (const position of positions) {
    if (position.liquidity === 'stuck') {
      warnings.push(`${position.symbol} trades so little that selling your shares could take about ${Math.ceil(position.daysToSell ?? 0)} trading days without pushing the price down.`);
    }
  }
  if (beta >= 1.2) warnings.push(`Your portfolio swings about ${beta.toFixed(1)} times as much as the market: bigger gains in rallies, bigger losses in falls.`);
  return warnings;
}

export function analysePortfolio(inputs: RiskPositionInput[]): PortfolioRisk {
  const totalValue = inputs.reduce((sum, input) => sum + positionValue(input), 0);
  if (inputs.length === 0 || totalValue <= 0) {
    return { totalValue: 0, positions: [], sectors: [], effectiveStocks: null, beta: null, betaAssumedPct: 0, daysToSellAll: null, warnings: [] };
  }

  const positions: RiskPosition[] = inputs
    .map((input) => {
      const value = positionValue(input);
      const days = daysToSell(input.quantity, input.avgDailyVolume);
      return { ...input, value, weightPct: (value / totalValue) * 100, daysToSell: days, liquidity: liquidityLevel(days) };
    })
    .sort((a, b) => b.value - a.value);

  const sectors = groupBySector(positions, totalValue);
  const sumOfSquares = positions.reduce((sum, position) => sum + (position.weightPct / 100) ** 2, 0);
  const { beta, assumedPct } = weightedBeta(positions);
  const knownDays = positions.map((position) => position.daysToSell).filter((days): days is number => days !== null);

  return {
    totalValue,
    positions,
    sectors,
    effectiveStocks: sumOfSquares > 0 ? 1 / sumOfSquares : null,
    beta,
    betaAssumedPct: assumedPct,
    daysToSellAll: knownDays.length > 0 ? Math.max(...knownDays) : null,
    warnings: riskWarnings(positions, sectors, beta),
  };
}
