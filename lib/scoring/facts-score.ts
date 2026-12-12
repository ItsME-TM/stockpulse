// "Company facts" part of the signal score (pure): data the app already collects but the score did not use.
// Value and profit growth (screener), the quality checks (Piotroski / Altman), director dealings, big-holder moves,
// unusual-activity flags. Each sign adds or takes points with a plain reason; the sum maps to -1..+1.
// Foreign flow is market-wide (CSE does not publish it per stock), so it tilts the market part instead (marketTilt).
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { StockDealingSummary, MEANINGFUL_DEALING_RS } from '@/lib/directors/dealings';
import { FlowSummary } from '@/lib/market/flows';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { QualityReport } from '@/lib/quality/scores';

export interface HolderMove {
  move: string; // new | increased | cut | left
  pctBefore: number | null;
  pctAfter: number | null;
  holderName: string;
}

export interface ActivityFlag {
  type: string; // volume_spike | accumulation | large_trades | breakout | disclosure_*
  riskLevel: string | null; // manipulation risk: low | medium | high
}

export interface FactsInput {
  row: ScreenerRow | null;
  sectorMedianPe: number | null;
  quality: QualityReport | null;
  dealing: StockDealingSummary | null; // last 90 days
  holderMoves: HolderMove[]; // last 120 days
  activity: ActivityFlag[]; // last 14 days
}

export interface FactSign {
  key: string;
  points: number;
  text: string;
}

export interface FactsScore {
  score: number; // -1..+1
  signs: FactSign[];
}

const FULL_SCALE_POINTS = 5; // +5 points (several strong good signs) = +1
const CHEAP_VS_SECTOR = 0.8;
const EXPENSIVE_VS_SECTOR = 1.6;
const GROWTH_STEP_PCT = 20; // +-20% profit growth = +-1 point (at most 1.5)
const MAX_GROWTH_POINTS = 1.5;
const BIG_RAISE_POINTS = 1; // a top-20 holder added 1+ percentage point of the company
const BIG_NEW_ENTRY_PCT = 2;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function valueSigns(row: ScreenerRow, sectorMedianPe: number | null): FactSign[] {
  const signs: FactSign[] = [];
  if (row.pe !== null && row.pe > 0 && sectorMedianPe && sectorMedianPe > 0) {
    if (row.pe <= sectorMedianPe * CHEAP_VS_SECTOR) {
      signs.push({ key: 'cheap', points: 1, text: `Cheap for its profit: P/E ${formatNumber(row.pe, 1)} vs ${formatNumber(sectorMedianPe, 1)} for its sector` });
    } else if (row.pe >= sectorMedianPe * EXPENSIVE_VS_SECTOR) {
      signs.push({ key: 'expensive', points: -0.5, text: `Expensive for its profit: P/E ${formatNumber(row.pe, 1)} vs ${formatNumber(sectorMedianPe, 1)} for its sector` });
    }
  }
  if (row.epsTtm !== null && row.epsTtm < 0 && !row.stale) signs.push({ key: 'loss', points: -1, text: 'Made a loss over the last 12 months' });
  if (row.pbv !== null && row.pbv > 0 && row.pbv < 1 && (row.roePct ?? 0) > 0) {
    signs.push({ key: 'below_book', points: 0.5, text: `Priced below its net assets (P/BV ${formatNumber(row.pbv, 2)}) while profitable` });
  }
  if (row.profitGrowthPct !== null && !row.stale) {
    const points = Math.round(clamp(row.profitGrowthPct / GROWTH_STEP_PCT, -MAX_GROWTH_POINTS, MAX_GROWTH_POINTS) * 100) / 100;
    if (Math.abs(points) >= 0.25) {
      const word = row.profitGrowthPct >= 0 ? 'up' : 'down';
      signs.push({ key: points > 0 ? 'growth' : 'shrinking', points, text: `Profit ${word} ${formatNumber(Math.abs(row.profitGrowthPct), 0)}% on last year` });
    }
  }
  return signs;
}

function qualitySigns(quality: QualityReport): FactSign[] {
  const signs: FactSign[] = [];
  const verdict = quality.piotroski?.verdict;
  if (verdict === 'strong') signs.push({ key: 'quality_strong', points: 1, text: `Business getting stronger (F-score ${quality.piotroski?.passed}/${quality.piotroski?.known})` });
  if (verdict === 'weak') signs.push({ key: 'quality_weak', points: -1, text: `Business getting weaker (F-score ${quality.piotroski?.passed}/${quality.piotroski?.known})` });
  if (quality.altman?.zone === 'distress') signs.push({ key: 'distress', points: -1, text: 'Balance sheet in the financial-distress zone (Altman Z)' });
  return signs;
}

function dealingSigns(dealing: StockDealingSummary): FactSign[] {
  if (Math.abs(dealing.netValue) < MEANINGFUL_DEALING_RS) return [];
  // Directors buy for one reason and sell for many, so buying counts more.
  if (dealing.lean === 'buying') return [{ key: 'director_buy', points: 1.5, text: `Directors bought ${formatRupeesShort(dealing.netValue)} net in 90 days` }];
  if (dealing.lean === 'selling') return [{ key: 'director_sell', points: -0.5, text: `Directors sold ${formatRupeesShort(-dealing.netValue)} net in 90 days` }];
  return [];
}

function holderSigns(moves: HolderMove[]): FactSign[] {
  const raised = moves.filter((move) =>
    move.move === 'new'
      ? (move.pctAfter ?? 0) >= BIG_NEW_ENTRY_PCT
      : move.move === 'increased' && move.pctAfter !== null && move.pctBefore !== null && move.pctAfter - move.pctBefore >= BIG_RAISE_POINTS,
  );
  const cut = moves.filter((move) =>
    move.move === 'left'
      ? (move.pctBefore ?? 0) >= BIG_NEW_ENTRY_PCT
      : move.move === 'cut' && move.pctAfter !== null && move.pctBefore !== null && move.pctBefore - move.pctAfter >= BIG_RAISE_POINTS,
  );
  const signs: FactSign[] = [];
  if (raised.length > 0) signs.push({ key: 'holder_raise', points: 1, text: `Big holder added to their stake: ${raised.map((move) => move.holderName).slice(0, 2).join(', ')}` });
  if (cut.length > 0) signs.push({ key: 'holder_cut', points: -0.5, text: `Big holder cut their stake: ${cut.map((move) => move.holderName).slice(0, 2).join(', ')}` });
  return signs;
}

function activitySigns(flags: ActivityFlag[]): FactSign[] {
  const signs: FactSign[] = [];
  // A possible pump-and-dump outweighs everything else on the chart.
  if (flags.some((flag) => flag.riskLevel === 'high' || flag.riskLevel === 'medium')) {
    signs.push({ key: 'pump_risk', points: -1.5, text: 'Recent trading looks like a possible pump-and-dump' });
    return signs;
  }
  if (flags.some((flag) => flag.type === 'accumulation')) signs.push({ key: 'accumulation', points: 0.75, text: 'Steady buying on rising volume (accumulation)' });
  if (flags.some((flag) => flag.type === 'breakout')) signs.push({ key: 'breakout', points: 0.5, text: 'Broke out above its recent range on volume' });
  return signs;
}

export function factsScore(input: FactsInput): FactsScore {
  const signs = [
    ...(input.row ? valueSigns(input.row, input.sectorMedianPe) : []),
    ...(input.quality ? qualitySigns(input.quality) : []),
    ...(input.dealing ? dealingSigns(input.dealing) : []),
    ...holderSigns(input.holderMoves),
    ...activitySigns(input.activity),
  ];
  const points = signs.reduce((sum, sign) => sum + sign.points, 0);
  return { score: Math.round(clamp(points / FULL_SCALE_POINTS, -1, 1) * 100) / 100, signs };
}

const FLOW_TILT = 0.3; // steady foreign buying / selling moves the market part by 0.3 (mood is -1..+1)

// Market part: the market brief's mood, nudged by a steady run of foreign buying or selling.
export function marketTilt(mood: number, flows: FlowSummary | null): number {
  if (!flows) return mood;
  return Math.round(clamp(mood + flows.direction * FLOW_TILT, -1, 1) * 100) / 100;
}
