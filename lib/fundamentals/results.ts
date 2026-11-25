// "Results day": a plain summary of a newly read quarterly report against the same period last year. Pure.
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { growthPct } from './compute';

export interface ResultsFigures {
  symbol: string;
  periodEnd: string | null;
  months: number | null;
  epsCumulative: number | null;
  epsCumulativePrior: number | null;
  revenueCumulative: number | null;
  revenueCumulativePrior: number | null;
  profitCumulative: number | null;
  profitCumulativePrior: number | null;
  url: string | null;
}

export type ResultsVerdict = 'strong' | 'weak' | 'mixed' | 'unknown';

export interface ResultsSummary {
  headline: string;
  lines: string[];
  verdict: ResultsVerdict;
  profitGrowthPct: number | null;
}

const STRONG_GROWTH_PCT = 20; // profit up this much on last year = strong
const WEAK_GROWTH_PCT = -20;

const VERDICT_WORDS: Record<ResultsVerdict, string> = {
  strong: 'Strong results',
  weak: 'Weak results',
  mixed: 'Mixed results',
  unknown: 'New results',
};

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function changeWords(current: number | null, prior: number | null): string | null {
  if (current === null || prior === null) return null;
  if (prior < 0 && current >= 0) return 'back to profit from a loss';
  if (prior >= 0 && current < 0) return 'turned to a loss';
  const change = growthPct(current, prior);
  if (change === null) return null;
  const direction = change >= 0 ? 'up' : 'down';
  return `${direction} ${formatNumber(Math.abs(change), 0)}% on last year`;
}

function verdictFor(profitCurrent: number | null, profitPrior: number | null, profitGrowth: number | null): ResultsVerdict {
  if (profitCurrent === null || profitPrior === null) return 'unknown';
  if (profitPrior < 0 && profitCurrent >= 0) return 'strong';
  if (profitPrior >= 0 && profitCurrent < 0) return 'weak';
  if (profitGrowth === null) return 'unknown';
  if (profitGrowth >= STRONG_GROWTH_PCT) return 'strong';
  if (profitGrowth <= WEAK_GROWTH_PCT) return 'weak';
  return 'mixed';
}

// "JKH: Strong results (6 months to 2026-09-30)" plus one line each for profit, revenue and EPS.
export function resultsSummary(figures: ResultsFigures): ResultsSummary {
  const period = figures.months ? `${figures.months} months to ${figures.periodEnd ?? '?'}` : `period to ${figures.periodEnd ?? '?'}`;
  const profitGrowth = growthPct(figures.profitCumulative, figures.profitCumulativePrior);
  const verdict = verdictFor(figures.profitCumulative, figures.profitCumulativePrior, profitGrowth);

  const lines: string[] = [];
  const profitChange = changeWords(figures.profitCumulative, figures.profitCumulativePrior);
  if (figures.profitCumulative !== null) {
    const prior = figures.profitCumulativePrior !== null ? ` vs ${formatRupeesShort(figures.profitCumulativePrior)}` : '';
    lines.push(`Profit ${formatRupeesShort(figures.profitCumulative)}${prior}${profitChange ? `: ${profitChange}` : ''}`);
  }
  const revenueChange = changeWords(figures.revenueCumulative, figures.revenueCumulativePrior);
  if (figures.revenueCumulative !== null) {
    lines.push(`Revenue ${formatRupeesShort(figures.revenueCumulative)}${revenueChange ? `: ${revenueChange}` : ''}`);
  }
  if (figures.epsCumulative !== null) {
    const prior = figures.epsCumulativePrior !== null ? ` (last year Rs ${formatNumber(figures.epsCumulativePrior)})` : '';
    lines.push(`Earnings per share Rs ${formatNumber(figures.epsCumulative)}${prior}`);
  }

  return {
    headline: `${shortSymbol(figures.symbol)}: ${VERDICT_WORDS[verdict]} (${period})`,
    lines,
    verdict,
    profitGrowthPct: profitGrowth,
  };
}

export function resultsText(figures: ResultsFigures): string {
  const summary = resultsSummary(figures);
  return [summary.headline, ...summary.lines.map((line) => `  ${line}`)].join('\n');
}

export const RESULTS_NOTE = 'Read from the company report by AI: check the report before acting. Prices often move on results within days.';
