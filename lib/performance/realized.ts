// Realized profit (from sells), dividends and fees per year, plus the paper profit still in your holdings. Pure.
// A sell's profit = what you got after fees - what those shares cost you (average cost, fees included).
import { applyShareChange, applyTrade, HoldingState } from './holdings';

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

// transactions: oldest first.
export function realizedSummary(transactions: RealizedTransaction[]): RealizedSummary {
  const states = new Map<number, HoldingState | null>();
  const years = new Map<string, YearSummary>();
  const sells: RealizedSell[] = [];
  const yearOf = (row: RealizedTransaction) => {
    const year = row.tradeDate.slice(0, 4);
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

// Paper profit in what you still hold, at the latest prices.
export function unrealizedRs(holdings: { quantity: number; avgCost: number; price: number | null }[]): number {
  return holdings.reduce((sum, holding) => {
    if (holding.price === null) return sum;
    return sum + holding.quantity * (holding.price - holding.avgCost);
  }, 0);
}
