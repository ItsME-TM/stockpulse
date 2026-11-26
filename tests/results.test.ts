// Tests: the company results summary.
import { describe, expect, it } from 'vitest';
import { resultsSummary, ResultsFigures, resultsText } from '@/lib/fundamentals/results';
import { buildDigestBlocks } from '@/lib/notify/digest';
import { formatResults } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';

const BASE: ResultsFigures = {
  symbol: 'JKH.N0000',
  periodEnd: '2026-09-30',
  months: 6,
  epsCumulative: 3.1,
  epsCumulativePrior: 2.2,
  revenueCumulative: 120e9,
  revenueCumulativePrior: 107e9,
  profitCumulative: 5.2e9,
  profitCumulativePrior: 3.7e9,
  url: 'https://cdn.cse.lk/report.pdf',
};

describe('results summary', () => {
  it('calls a big profit rise strong and explains each figure', () => {
    const summary = resultsSummary(BASE);
    expect(summary.verdict).toBe('strong');
    expect(summary.headline).toBe('JKH: Strong results (6 months to 2026-09-30)');
    expect(summary.lines).toEqual([
      'Profit Rs 5.2 bn vs Rs 3.7 bn: up 41% on last year',
      'Revenue Rs 120.0 bn: up 12% on last year',
      'Earnings per share Rs 3.10 (last year Rs 2.20)',
    ]);
  });

  it('handles falls, losses and missing comparisons', () => {
    expect(resultsSummary({ ...BASE, profitCumulative: 2.5e9 }).verdict).toBe('weak');
    expect(resultsSummary({ ...BASE, profitCumulative: 3.9e9 }).verdict).toBe('mixed');
    const toLoss = resultsSummary({ ...BASE, profitCumulative: -1e9 });
    expect(toLoss.verdict).toBe('weak');
    expect(toLoss.lines[0]).toContain('turned to a loss');
    const recovered = resultsSummary({ ...BASE, profitCumulative: 1e9, profitCumulativePrior: -2e9 });
    expect(recovered.verdict).toBe('strong');
    expect(recovered.lines[0]).toContain('back to profit from a loss');
    expect(resultsSummary({ ...BASE, profitCumulativePrior: null }).verdict).toBe('unknown');
  });

  it('goes into the digest and /results', () => {
    const base = { mode: 'evening' as const, date: '2026-11-25', brief: null, holdings: [], watchlist: [], macroEvents: [], activity: [] };
    const blocks = buildDigestBlocks({ ...base, newResults: [resultsText(BASE)] });
    const block = blocks.find((text) => text.includes('New quarterly results'))!;
    expect(block).toContain('JKH: Strong results');
    expect(buildDigestBlocks({ ...base, newResults: [] }).some((text) => text.includes('New quarterly results'))).toBe(false);

    expect(COMMANDS.some((command) => command.name === 'results')).toBe(true);
    const older = { ...BASE, symbol: 'COMB.N0000', periodEnd: '2026-06-30' };
    const reply = formatResults([older, BASE]);
    expect(reply.indexOf('JKH')).toBeLessThan(reply.indexOf('COMB'));
    expect(formatResults([])).toContain('No quarterly reports read yet');
  });
});
