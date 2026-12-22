// Manipulation ("pump and dump") risk for a price/volume flag. Small, illiquid stocks that jump with
// no official news are the classic pattern on the CSE: rumour, price up, insiders sell, price falls.

export type RiskLevel = 'low' | 'medium' | 'high';

export interface RiskInput {
  marketCap: number | null; // LKR
  averageTurnover20d: number | null; // LKR per day
  priceMove5dPct: number | null;
  hasNewsOrDisclosure: boolean;
}

export interface RiskResult {
  level: RiskLevel;
  reasons: string[];
}

// Saved in activity_signals.details.risk_reasons; the whale footprint reads it back.
export const NO_NEWS_REASON = 'no official announcement or news explains it';
// Also saved there; the Telegram digest shortens them (lib/notify/activity-text).
export const VERY_SMALL_COMPANY_REASON = 'very small company (easy to push the price)';
export const SMALL_COMPANY_REASON = 'small company';
export const LITTLE_TRADING_REASON = 'normally very little trading (hard to sell quickly)';
export const LIGHT_TRADING_REASON = 'normally light trading';

const SMALL_CAP_LKR = 2_000_000_000; // Rs 2 bn
const MID_CAP_LKR = 10_000_000_000; // Rs 10 bn
const LOW_LIQUIDITY_LKR = 2_000_000; // Rs 2 mn a day
const MEDIUM_LIQUIDITY_LKR = 10_000_000; // Rs 10 mn a day
const BIG_MOVE_PCT = 20;
const MEDIUM_MOVE_PCT = 10;
const HIGH_RISK_POINTS = 5;
const MEDIUM_RISK_POINTS = 3;

export function assessManipulationRisk(input: RiskInput): RiskResult {
  let points = 0;
  const reasons: string[] = [];

  if (input.marketCap !== null && input.marketCap < SMALL_CAP_LKR) {
    points += 2;
    reasons.push(VERY_SMALL_COMPANY_REASON);
  } else if (input.marketCap !== null && input.marketCap < MID_CAP_LKR) {
    points += 1;
    reasons.push(SMALL_COMPANY_REASON);
  }

  if (input.averageTurnover20d !== null && input.averageTurnover20d < LOW_LIQUIDITY_LKR) {
    points += 2;
    reasons.push(LITTLE_TRADING_REASON);
  } else if (input.averageTurnover20d !== null && input.averageTurnover20d < MEDIUM_LIQUIDITY_LKR) {
    points += 1;
    reasons.push(LIGHT_TRADING_REASON);
  }

  const move = Math.abs(input.priceMove5dPct ?? 0);
  if (move >= BIG_MOVE_PCT) {
    points += 2;
    reasons.push(`price moved ${Math.round(move)}% in 5 days`);
  } else if (move >= MEDIUM_MOVE_PCT) {
    points += 1;
    reasons.push(`price moved ${Math.round(move)}% in 5 days`);
  }

  if (!input.hasNewsOrDisclosure) {
    points += 2;
    reasons.push(NO_NEWS_REASON);
  }

  if (points >= HIGH_RISK_POINTS) return { level: 'high', reasons };
  if (points >= MEDIUM_RISK_POINTS) return { level: 'medium', reasons };
  return { level: 'low', reasons };
}
