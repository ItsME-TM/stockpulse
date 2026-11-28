// Realized profit (from sells), dividends and fees per year, plus the paper profit still in your holdings. Pure.
// A sell's profit = what you got after fees - what those shares cost you (average cost, fees included).
import { applyShareChange, applyTrade, HoldingState } from './holdings';
import { DIVIDEND_TAX_PCT } from '@/lib/events/income';

const TAX_YEAR_START_MONTH = 4; // the Sri Lankan year of assessment runs 1 April - 31 March
const PERCENT = 100;

// "2026" for any date in 2026.
export function calendarYear(date: string): string {
  return date.slice(0, 4);
}

// Sri Lankan tax year (year of assessment): 2026-03-31 -> "2025/26", 2026-04-01 -> "2026/27".
export function taxYearOf(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const startYear = month >= TAX_YEAR_START_MONTH ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}/${endShort}`;
}

export interface RealizedTransaction {
  id: number;
  stockId: number;
  symbol: string;
  tradeDate: string;
  kind: 'opening' | 'buy' | 'sell' | 'dividend' | 'split';
  quantity: number | null;
  price: number | null;
  fees: number;
  amount: number | null;
  costBasis: number | null; // avg cost per share when the sell was recorded / real cost of an opening position
}

export interface RealizedSell {
  transactionId: number;
  tradeDate: string;
  symbol: string;
  quantity: number;
  price: number;
  costPerShare: number;
  profitRs: number;
  profitPct: number;
  estimated: boolean; // cost worked out from the trade history, not saved at the time
}

export interface YearSummary {
  year: string;
  realizedRs: number;
  dividendsRs: number;
  feesRs: number;
  sells: number;
}

export interface RealizedSummary {
  years: YearSummary[]; // newest first
  sells: RealizedSell[]; // newest first
  realizedRs: number;
  dividendsRs: number;
  feesRs: number;
}

function emptyYear(year: string): YearSummary {
  return { year, realizedRs: 0, dividendsRs: 0, feesRs: 0, sells: 0 };
}

// transactions: oldest first. periodOf groups the totals: calendar years by default, or taxYearOf.
export function realizedSummary(transactions: RealizedTransaction[], periodOf: (date: string) => string = calendarYear): RealizedSummary {
  const states = new Map<number, HoldingState | null>();
  const years = new Map<string, YearSummary>();
  const sells: RealizedSell[] = [];
  const yearOf = (row: RealizedTransaction) => {
    const year = periodOf(row.tradeDate);
    const summary = years.get(year) ?? emptyYear(year);
    years.set(year, summary);
    return summary;
  };

  for (const row of transactions) {
    const quantity = row.quantity ?? 0;
    const price = row.price ?? 0;
    if (row.kind === 'dividend') {
      yearOf(row).dividendsRs += row.amount ?? 0;
      continue;
    }
    if (row.kind === 'opening') {
      states.set(row.stockId, { quantity, avgCost: row.costBasis ?? price });
      continue;
    }
    if (row.kind === 'split') {
      states.set(row.stockId, applyShareChange(states.get(row.stockId) ?? null, quantity));
      continue;
    }
    yearOf(row).feesRs += row.fees;
    const state = states.get(row.stockId) ?? null;
    if (row.kind === 'buy') {
      states.set(row.stockId, applyTrade(state, { kind: 'buy', quantity, price, fees: row.fees }));
      continue;
    }
    // sell
    const costPerShare = row.costBasis ?? state?.avgCost ?? price;
    const profitRs = quantity * price - row.fees - quantity * costPerShare;
    const summary = yearOf(row);
    summary.realizedRs += profitRs;
    summary.sells += 1;
    sells.push({
      transactionId: row.id,
      tradeDate: row.tradeDate,
      symbol: row.symbol,
      quantity,
      price,
      costPerShare,
      profitRs,
      profitPct: costPerShare > 0 ? (profitRs / (quantity * costPerShare)) * 100 : 0,
      estimated: row.costBasis === null,
    });
    const remaining = (state?.quantity ?? 0) - quantity;
    states.set(row.stockId, remaining > 0 ? { quantity: remaining, avgCost: state?.avgCost ?? costPerShare } : null);
  }

  const yearList = Array.from(years.values()).sort((a, b) => b.year.localeCompare(a.year));
  return {
    years: yearList,
    sells: sells.reverse(),
    realizedRs: yearList.reduce((sum, year) => sum + year.realizedRs, 0),
    dividendsRs: yearList.reduce((sum, year) => sum + year.dividendsRs, 0),
    feesRs: yearList.reduce((sum, year) => sum + year.feesRs, 0),
  };
}

export interface TaxYearRow extends YearSummary {
  dividendsGrossRs: number; // before the withholding tax the company kept
  dividendTaxRs: number; // withholding tax taken from your dividends
}

// Dividends are recorded as the money you received (after tax), so the gross amount and the tax withheld are
// worked back from the withholding rate. A record for your tax return, not tax advice: check the current rules.
export function taxYearRows(summary: RealizedSummary): TaxYearRow[] {
  const keptShare = 1 - DIVIDEND_TAX_PCT / PERCENT;
  return summary.years.map((year) => {
    const gross = year.dividendsRs / keptShare;
    return { ...year, dividendsGrossRs: gross, dividendTaxRs: gross - year.dividendsRs };
  });
}

// Paper profit in what you still hold, at the latest prices.
export function unrealizedRs(holdings: { quantity: number; avgCost: number; price: number | null }[]): number {
  return holdings.reduce((sum, holding) => {
    if (holding.price === null) return sum;
    return sum + holding.quantity * (holding.price - holding.avgCost);
  }, 0);
}
