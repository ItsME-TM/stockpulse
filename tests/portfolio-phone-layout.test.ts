// Tests: the Portfolio page fits a phone screen. Checks the markup that decides the width (no browser here to measure it):
// the "Where your money is" donut and sector list sit in a column that can shrink, the long "Other" symbol list wraps
// instead of running off the screen, and the holdings' Buy, Sell and Remove buttons stay on one line.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AllocationChart } from '@/components/AllocationChart';
import { buildAllocation } from '@/lib/portfolio/allocation';

// Like the portfolio in the bug report: 22 stocks in 14 sectors, so 7 sectors plus a long "Other".
const SECTORS = ['Capital Goods', 'Banks', 'Diversified Financials', 'Food, Beverage & Tobacco', 'Insurance', 'Real Estate Management & Development', 'Energy', 'Materials', 'Utilities', 'Telecommunication Services', 'Retailing', 'Consumer Services', 'Transportation', 'Health Care'];
const holdings = Array.from({ length: 22 }, (_, index) => ({
  symbol: `STK${String(index + 1).padStart(2, '0')}.N0000`,
  sector: SECTORS[index % SECTORS.length],
  value: 100_000 - index * 3_000,
  targetPct: null,
}));

function render(): string {
  return renderToStaticMarkup(createElement(AllocationChart, { allocation: buildAllocation(holdings) }));
}

describe('Portfolio page on a phone', () => {
  it('lets the donut and sector list column shrink to the screen', () => {
    const html = render();
    // A bare grid column grows to its widest line; minmax(0, 1fr) keeps it the width of the card.
    expect(html).toContain('grid grid-cols-[minmax(0,1fr)] items-center gap-4 sm:grid-cols-[auto_minmax(0,1fr)]');
    expect(html).toMatch(/<svg[^>]*class="mx-auto block h-auto max-w-full"/);
  });

  it('wraps the long "Other" symbol list and shows every symbol', () => {
    const html = render();
    const allocation = buildAllocation(holdings);
    const other = allocation.sectors.find((slice) => slice.sector === 'Other');
    expect(other && other.symbols.length).toBeGreaterThan(5);
    expect(html).toContain(`<span class="block break-words text-xs muted">${other!.symbols.join(', ')}</span>`);
    expect(html).not.toMatch(/class="block truncate text-xs muted"/);
  });

  it('keeps the Buy, Sell and Remove buttons on one line in the holdings table', () => {
    const page = readFileSync(path.resolve(__dirname, '../app/portfolio/page.tsx'), 'utf8');
    expect(page).toContain('<div className="flex items-center gap-2 whitespace-nowrap">');
    expect(page).not.toContain('<div className="flex flex-wrap items-center gap-2">\n                      <Link className="btn" href={`/stocks/${encodeURIComponent(stock?.symbol ?? \'\')}?trade=buy#trade`}>');
  });
});
