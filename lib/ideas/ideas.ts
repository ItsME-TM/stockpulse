// Weekly idea list: stocks where several independent good signs line up. Pure.
// Each sign adds points with a plain reason; warning signs subtract. A stock needs at least two different good signs,
// so one cheap ratio alone never makes the list. This is a list to research, not a buy list.
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { SectorAverages } from '@/lib/fundamentals/explain';
import { StockDealingSummary } from '@/lib/directors/dealings';
import { normalizeSector } from '@/lib/macro/factors';

export interface IdeaContext {
  sectorAverages: Map<string, SectorAverages>; // by sector name as stored
  dealings: Map<number, StockDealingSummary>; // last 90 days
  sectorMonthPct: Map<string, number>; // normalised sector -> median 1-month change
  signals: Map<number, string>; // latest AI signal (only analysed stocks)
  riskFlagged: Set<number>; // recent medium/high pump-and-dump warnings
  dailyTurnoverRs: Map<number, number>; // average rupees traded per day
  heldIds: Set<number>;
  evidence?: Map<string, string>; // sign key -> "historically ..." sentence (event studies)
}

export interface Idea {
  stockId: number;
  symbol: string;
  name: string;
  sector: string | null;
  price: number | null;
  score: number;
  reasons: string[];
  cautions: string[];
  signKeys: string[]; // which good signs fired (for the evidence lines)
  isHeld: boolean;
}

export const MIN_DAILY_TURNOVER_RS = 1_000_000; // below this, buying (and later selling) moves the price against you
export const MIN_GOOD_SIGNS = 2;
export const MIN_SCORE = 4;
export const IDEAS_SHOWN = 12;

const CHEAP_VS_SECTOR = 0.8; // P/E at least 20% below the sector's middle company
const HIGH_ROE_PCT = 15;
const STRONG_GROWTH_PCT = 20;
const WEAK_GROWTH_PCT = -20;
const HIGH_YIELD_PCT = 5;
const SECTOR_RISING_PCT = 2;
const SECTOR_FALLING_PCT = -4;
const BUY_SIGNALS = ['BUY', 'STRONG_BUY'];
const SELL_SIGNALS = ['SELL', 'STRONG_SELL'];

interface Sign {
  key: string;
  points: number;
  text: string;
}

function goodSigns(row: ScreenerRow, context: IdeaContext): Sign[] {
  const signs: Sign[] = [];
  const sector = row.sector ? context.sectorAverages.get(row.sector) : undefined;
  if (row.pe !== null && row.pe > 0 && sector?.medianPe && row.pe <= sector.medianPe * CHEAP_VS_SECTOR) {
    signs.push({ key: 'cheap', points: 2, text: `Cheap for its profit: P/E ${formatNumber(row.pe, 1)} vs ${formatNumber(sector.medianPe, 1)} for its sector` });
  }
  if (row.pbv !== null && row.pbv > 0 && row.pbv < 1 && (row.roePct ?? 0) > 0) {
    signs.push({ key: 'below_book', points: 1, text: `Priced below its net assets (P/BV ${formatNumber(row.pbv, 2)}) while profitable` });
  }
  if (row.roePct !== null && row.roePct >= HIGH_ROE_PCT) {
    signs.push({ key: 'quality', points: 1, text: `Uses its capital well: ROE ${formatNumber(row.roePct, 0)}%` });
  }
  if (row.profitGrowthPct !== null && row.profitGrowthPct >= STRONG_GROWTH_PCT && !row.stale) {
    signs.push({ key: 'results_strong', points: 2, text: `Profit up ${formatNumber(row.profitGrowthPct, 0)}% on last year` });
  }
  if (row.dividendYieldPct !== null && row.dividendYieldPct >= HIGH_YIELD_PCT) {
    signs.push({ key: 'yield', points: 1, text: `Dividend yield ${formatNumber(row.dividendYieldPct, 1)}%` });
  }
  const dealing = context.dealings.get(row.id);
  if (dealing && dealing.lean === 'buying' && Math.abs(dealing.netValue) >= 1_000_000) {
    signs.push({ key: 'director_buy', points: 2, text: `Directors bought ${formatRupeesShort(dealing.netValue)} net in the last 90 days` });
  }
  const sectorMove = row.sector ? context.sectorMonthPct.get(normalizeSector(row.sector)) : undefined;
  if (sectorMove !== undefined && sectorMove >= SECTOR_RISING_PCT) {
    signs.push({ key: 'sector_rising', points: 1, text: `Its sector is rising: typical stock +${formatNumber(sectorMove, 1)}% this month` });
  }
  const signal = context.signals.get(row.id);
  if (signal && BUY_SIGNALS.includes(signal)) signs.push({ key: 'ai_buy', points: 1, text: `AI signal: ${signal === 'STRONG_BUY' ? 'Strong Buy' : 'Buy'}` });
  return signs;
}

function warningSigns(row: ScreenerRow, context: IdeaContext): Sign[] {
  const signs: Sign[] = [];
  if (row.profitGrowthPct !== null && row.profitGrowthPct <= WEAK_GROWTH_PCT) {
    signs.push({ key: 'results_weak', points: -2, text: `Profit down ${formatNumber(Math.abs(row.profitGrowthPct), 0)}% on last year` });
  }
  const dealing = context.dealings.get(row.id);
  if (dealing && dealing.lean === 'selling' && Math.abs(dealing.netValue) >= 1_000_000) {
    signs.push({ key: 'director_sell', points: -1, text: `Directors sold ${formatRupeesShort(-dealing.netValue)} net in the last 90 days` });
  }
  const sectorMove = row.sector ? context.sectorMonthPct.get(normalizeSector(row.sector)) : undefined;
  if (sectorMove !== undefined && sectorMove <= SECTOR_FALLING_PCT) {
    signs.push({ key: 'sector_falling', points: -1, text: `Its sector is falling: typical stock ${formatNumber(sectorMove, 1)}% this month` });
  }
  const signal = context.signals.get(row.id);
  if (signal && SELL_SIGNALS.includes(signal)) signs.push({ key: 'ai_sell', points: -1, text: 'AI signal: Sell' });
  if (row.stale) signs.push({ key: 'stale', points: 0, text: 'Profit figures come from an old report' });
  return signs;
}

// Stocks never shown: no price, too little trading to get in and out, or flagged as a possible pump-and-dump.
function excluded(row: ScreenerRow, context: IdeaContext): boolean {
  if (row.price === null) return true;
  if (context.riskFlagged.has(row.id)) return true;
  const turnover = context.dailyTurnoverRs.get(row.id);
  return turnover === undefined || turnover < MIN_DAILY_TURNOVER_RS;
}

export function findIdeas(rows: ScreenerRow[], context: IdeaContext): Idea[] {
  const ideas: Idea[] = [];
  for (const row of rows) {
    if (excluded(row, context)) continue;
    const good = goodSigns(row, context);
    if (good.length < MIN_GOOD_SIGNS) continue;
    const warnings = warningSigns(row, context);
    const score = [...good, ...warnings].reduce((sum, sign) => sum + sign.points, 0);
    if (score < MIN_SCORE) continue;
    const evidence = good.map((sign) => context.evidence?.get(sign.key)).filter((line): line is string => Boolean(line));
    ideas.push({
      stockId: row.id,
      symbol: row.symbol,
      name: row.name,
      sector: row.sector,
      price: row.price,
      score,
      reasons: [...good.map((sign) => sign.text), ...evidence],
      cautions: warnings.map((sign) => sign.text),
      signKeys: good.map((sign) => sign.key),
      isHeld: context.heldIds.has(row.id),
    });
  }
  return ideas.sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol)).slice(0, IDEAS_SHOWN);
}

export const IDEAS_NOTE =
  'Stocks where several good signs line up, from public data. A starting point for your own research, not advice: read the latest report and news, and use the pre-trade check before buying.';

// One line per idea for Telegram.
export function ideaLine(idea: Idea): string {
  const held = idea.isHeld ? ' (you hold it)' : '';
  const cautions = idea.cautions.length > 0 ? ` Watch: ${idea.cautions.join('; ')}.` : '';
  return `${idea.symbol.split('.')[0]}${held} (score ${idea.score}): ${idea.reasons.join('; ')}.${cautions}`;
}
