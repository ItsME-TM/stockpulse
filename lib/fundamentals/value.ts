// "Is it worth more than a T-bill?" for one stock. Pure.
// In Sri Lanka a T-bill or FD is the safe alternative, so a share has to earn clearly more than that to be worth the
// risk. This compares what the company earns and pays on today's price with your T-bill rate, and adds the Graham
// number (a classic, conservative fair-value check). A rough guide for research, never a price target.
import { formatNumber } from '@/lib/db/queries';
import { DIVIDEND_TAX_PCT } from '@/lib/events/income';
import { blocks, bold, bullet, note, title } from '@/lib/telegram/layout';

export const GRAHAM_MULTIPLE = 22.5; // Benjamin Graham: at most 15x earnings x 1.5x book value
const PERCENT = 100;
const CLEAR_PREMIUM_PTS = 2; // earnings yield at least 2 points above the T-bill = clearly better paid for the risk
const CLEARLY_ABOVE_GRAHAM_PCT = -50; // price more than 50% above the Graham number

export type ValueLevel = 'better_than_tbill' | 'about_the_same' | 'worse_than_tbill' | 'unknown';

export interface StockValueInput {
  price: number | null;
  epsTtm: number | null; // last 12 months' earnings per share
  navPerShare: number | null;
  dividendYieldPct: number | null;
  tbillPct: number | null; // your yearly T-bill rate (Performance page)
}

export interface StockValue {
  earningsYieldPct: number | null;
  dividendYieldPct: number | null;
  dividendYieldAfterTaxPct: number | null;
  tbillPct: number | null;
  premiumPts: number | null; // earnings yield minus the T-bill rate
  tbillParityPrice: number | null; // the price at which today's profit earns exactly the T-bill rate
  grahamNumber: number | null;
  marginOfSafetyPct: number | null; // how far the price is below the Graham number (negative = above it)
  level: ValueLevel;
  sentences: string[];
}

function positive(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0;
}

function levelFor(premiumPts: number | null, marginOfSafetyPct: number | null): ValueLevel {
  if (premiumPts === null) return 'unknown';
  const farAboveGraham = marginOfSafetyPct !== null && marginOfSafetyPct <= CLEARLY_ABOVE_GRAHAM_PCT;
  if (premiumPts >= CLEAR_PREMIUM_PTS && !farAboveGraham) return 'better_than_tbill';
  if (premiumPts <= -CLEAR_PREMIUM_PTS) return 'worse_than_tbill';
  return 'about_the_same';
}

function earningsSentence(earningsYieldPct: number, tbillPct: number | null, premiumPts: number | null): string {
  const earns = `At today's price the company earns ${formatNumber(earningsYieldPct, 1)}% a year on what you pay (100 ÷ P/E)`;
  if (tbillPct === null || premiumPts === null) return `${earns}. Add your T-bill rate on the Performance page to compare it with a T-bill.`;
  if (premiumPts >= CLEAR_PREMIUM_PTS) {
    return `${earns}, vs ${formatNumber(tbillPct, 1)}% from a T-bill: ${formatNumber(premiumPts, 1)} points more for taking share risk.`;
  }
  if (premiumPts <= -CLEAR_PREMIUM_PTS) {
    return `${earns}, less than the ${formatNumber(tbillPct, 1)}% a T-bill pays with no risk: the price only makes sense if profit grows strongly.`;
  }
  return `${earns}, about the same as a T-bill (${formatNumber(tbillPct, 1)}%): little extra reward for the risk of owning a share.`;
}

function grahamSentence(grahamNumber: number, price: number, marginOfSafetyPct: number): string {
  const base = `Graham number Rs ${formatNumber(grahamNumber)} (√(22.5 × EPS × book value per share))`;
  if (marginOfSafetyPct >= 0) return `${base}: the price is ${formatNumber(marginOfSafetyPct, 0)}% below it, a margin of safety.`;
  return `${base}: the price (Rs ${formatNumber(price)}) is ${formatNumber(-marginOfSafetyPct, 0)}% above it. Fine for a fast grower, a warning for a slow one.`;
}

export function stockValue(input: StockValueInput): StockValue {
  const sentences: string[] = [];
  const tbillPct = positive(input.tbillPct) ? input.tbillPct : null;
  const price = positive(input.price) ? input.price : null;

  let earningsYieldPct: number | null = null;
  let premiumPts: number | null = null;
  let tbillParityPrice: number | null = null;
  if (price !== null && positive(input.epsTtm)) {
    earningsYieldPct = (input.epsTtm / price) * PERCENT;
    premiumPts = tbillPct === null ? null : earningsYieldPct - tbillPct;
    tbillParityPrice = tbillPct === null ? null : input.epsTtm / (tbillPct / PERCENT);
    sentences.push(earningsSentence(earningsYieldPct, tbillPct, premiumPts));
    if (tbillParityPrice !== null) {
      sentences.push(`At the T-bill rate, today's profit is worth about Rs ${formatNumber(tbillParityPrice)} a share (the price is Rs ${formatNumber(price)}).`);
    }
  } else if (input.epsTtm !== null && input.epsTtm <= 0) {
    sentences.push('It made a loss over the last 12 months, so it earns nothing on its price yet: any value depends on a recovery.');
  }

  const dividendYieldPct = positive(input.dividendYieldPct) ? input.dividendYieldPct : null;
  const dividendYieldAfterTaxPct = dividendYieldPct === null ? null : dividendYieldPct * (1 - DIVIDEND_TAX_PCT / PERCENT);
  if (dividendYieldPct !== null && dividendYieldAfterTaxPct !== null) {
    const versus = tbillPct === null ? '' : ` vs the T-bill's ${formatNumber(tbillPct, 1)}%`;
    sentences.push(`Dividends pay ${formatNumber(dividendYieldPct, 1)}% a year (${formatNumber(dividendYieldAfterTaxPct, 1)}% after the ${DIVIDEND_TAX_PCT}% tax)${versus}.`);
  }

  let grahamNumber: number | null = null;
  let marginOfSafetyPct: number | null = null;
  if (price !== null && positive(input.epsTtm) && positive(input.navPerShare)) {
    grahamNumber = Math.sqrt(GRAHAM_MULTIPLE * input.epsTtm * input.navPerShare);
    marginOfSafetyPct = ((grahamNumber - price) / grahamNumber) * PERCENT;
    sentences.push(grahamSentence(grahamNumber, price, marginOfSafetyPct));
  }

  return {
    earningsYieldPct,
    dividendYieldPct,
    dividendYieldAfterTaxPct,
    tbillPct,
    premiumPts,
    tbillParityPrice,
    grahamNumber,
    marginOfSafetyPct,
    level: levelFor(premiumPts, marginOfSafetyPct),
    sentences,
  };
}

export const VALUE_LEVEL_LABELS: Record<ValueLevel, string> = {
  better_than_tbill: 'Earns clearly more than a T-bill',
  about_the_same: 'About the same as a T-bill',
  worse_than_tbill: 'Earns less than a T-bill',
  unknown: 'Not enough figures',
};

// The /value SYMBOL reply.
export function formatStockValue(symbol: string, value: StockValue): string {
  return blocks(
    title('💰', `${symbol.split('.')[0]}: worth more than a T-bill?`),
    bold(VALUE_LEVEL_LABELS[value.level]),
    value.sentences.length > 0 ? value.sentences.map(bullet).join('\n') : 'No earnings or book value on file for this stock yet.',
    note('A rough guide from the last 12 months of profit, not a price target. Not financial advice.'),
  );
}
