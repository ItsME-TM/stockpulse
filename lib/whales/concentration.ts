// How concentrated a company's ownership is, from its latest top-20 list (pure).
// This is about the stock (how freely its shares trade), never a claim about any holder.

export type ConcentrationLevel = 'normal' | 'high' | 'very_high';

export interface OwnershipHolder {
  rank: number;
  holder_name: string;
  holder_key: string;
  shares: number;
  pct: number | null;
}

export interface OwnershipSummary {
  asOf: string;
  largestName: string | null;
  largestPct: number | null;
  top20Pct: number | null; // all printed holders together
  publicHoldingPct: number | null; // as printed in the report (free float)
  level: ConcentrationLevel;
  warning: string | null;
}

// Rough lines: CSE asks most listed companies to keep 10-20% or more in public hands.
const VERY_HIGH_LARGEST_PCT = 50;
const HIGH_LARGEST_PCT = 30;
const HIGH_TOP20_PCT = 90;
const VERY_LOW_PUBLIC_PCT = 10;
const LOW_PUBLIC_PCT = 20;

function levelFor(largestPct: number | null, top20Pct: number | null, publicPct: number | null): ConcentrationLevel {
  if ((largestPct !== null && largestPct >= VERY_HIGH_LARGEST_PCT) || (publicPct !== null && publicPct < VERY_LOW_PUBLIC_PCT)) return 'very_high';
  if (largestPct !== null && largestPct >= HIGH_LARGEST_PCT) return 'high';
  if (top20Pct !== null && top20Pct >= HIGH_TOP20_PCT) return 'high';
  if (publicPct !== null && publicPct < LOW_PUBLIC_PCT) return 'high';
  return 'normal';
}

function round(value: number): string {
  return value.toFixed(0);
}

export function summariseOwnership(asOf: string, holders: OwnershipHolder[], publicHoldingPct: number | null, symbol: string): OwnershipSummary {
  const withPct = holders.filter((holder) => holder.pct !== null);
  const largest = [...holders].sort((a, b) => b.shares - a.shares)[0] ?? null;
  const largestPct = largest?.pct ?? null;
  const top20Pct = withPct.length === holders.length && holders.length > 0 ? withPct.reduce((sum, holder) => sum + (holder.pct ?? 0), 0) : null;
  const level = levelFor(largestPct, top20Pct, publicHoldingPct);

  let warning: string | null = null;
  if (level !== 'normal') {
    const facts: string[] = [];
    if (largestPct !== null) facts.push(`the largest holder owns ${round(largestPct)}%`);
    if (top20Pct !== null) facts.push(`the top 20 own ${round(top20Pct)}%`);
    if (publicHoldingPct !== null) facts.push(`the public holds ${round(publicHoldingPct)}%`);
    warning =
      `${symbol}: ${facts.join(', ')} (list of ${asOf}). Few shares trade freely, so small trades can move the price a lot ` +
      'and a big position can be hard to sell.';
  }

  return { asOf, largestName: largest?.holder_name ?? null, largestPct, top20Pct, publicHoldingPct, level, warning };
}
