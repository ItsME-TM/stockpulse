// Backtest page (/backtest): replay a simple stock-picking rule over past CSE prices, with fees, against the ASPI.
// Tells you whether a strategy actually worked here before you put money on it.
import Form from 'next/form';
import FilterSubmitButton from '@/components/FilterSubmitButton';
import ReturnsChart from '@/components/ReturnsChart';
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { BacktestResult, RebalanceEvery, STRATEGIES, StrategyKey } from '@/lib/backtest/engine';
import { loadBacktestRun } from '@/lib/backtest/load';
import { RuleComparisonCard } from '@/components/RuleComparisonCard';
import { loadRuleComparison } from '@/lib/scoring/validate-load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Backtest' };

const TOP_CHOICES = [5, 10, 15, 20];
const CAPITAL_CHOICES = [500_000, 1_000_000, 5_000_000, 20_000_000];
const DEFAULT_TOP = 10;
const DEFAULT_CAPITAL = 1_000_000;
const FEW_STOCKS = 100; // fewer stocks with history than this: the full price backfill hasn't run yet
const MAX_REBALANCE_ROWS = 24;

interface BacktestSearchParams {
  strategy?: string;
  top?: string;
  rebalance?: string;
  capital?: string;
}

function pickNumber(value: string | undefined, choices: number[], fallback: number): number {
  const parsed = Number(value);
  return choices.includes(parsed) ? parsed : fallback;
}

function signedPct(value: number | null): string {
  if (value === null) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, 1)}%`;
}

function toneFor(value: number | null): string {
  if (value === null || value === 0) return '';
  return value > 0 ? 'text-up' : 'text-down';
}

function Stat({ label, value, note, tone = '' }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${tone}`}>{value}</div>
      {note && <p className="mt-1 text-xs muted">{note}</p>}
    </div>
  );
}

function verdict(result: BacktestResult): string {
  if (result.aspiReturnPct === null) return 'No ASPI figures for these dates, so there is nothing to compare with.';
  const gap = result.totalReturnPct - result.aspiReturnPct;
  if (Math.abs(gap) < 2) return 'About the same as simply holding the market, after fees.';
  if (gap > 0) return `Beat the ASPI by ${formatNumber(gap, 1)} percentage points after fees, over these dates.`;
  return `Did ${formatNumber(-gap, 1)} percentage points worse than the ASPI after fees: holding the market would have been better.`;
}

export default async function BacktestPage({ searchParams }: { searchParams: Promise<BacktestSearchParams> }) {
  const params = await searchParams;
  const strategy = (STRATEGIES.find((item) => item.key === params.strategy)?.key ?? 'momentum') as StrategyKey;
  const rebalance: RebalanceEvery = params.rebalance === 'quarterly' ? 'quarterly' : 'monthly';
  const topN = pickNumber(params.top, TOP_CHOICES, DEFAULT_TOP);
  const capitalRs = pickNumber(params.capital, CAPITAL_CHOICES, DEFAULT_CAPITAL);

  // Cached per choice until the price data changes (signed-in check: middleware sends visitors to /login).
  const [data, comparison] = await Promise.all([loadBacktestRun({ strategy, topN, rebalance, capitalRs }), loadRuleComparison().catch(() => null)]);
  const result = data.result;
  const info = STRATEGIES.find((item) => item.key === strategy) ?? STRATEGIES[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Backtest</h1>
        <p className="mt-1 text-sm muted">
          Would a simple rule have made money on the CSE? Pick a rule; the app replays it over past prices, buying the top stocks at the start of each
          month or quarter, paying the usual 1.12% fees on every trade, and compares the result with simply holding the ASPI.
        </p>
      </div>

      <Form action="/backtest" className="card grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
        <select name="strategy" className="input" defaultValue={strategy} aria-label="Rule">
          {STRATEGIES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
        <select name="top" className="input" defaultValue={String(topN)} aria-label="Number of stocks">
          {TOP_CHOICES.map((count) => (
            <option key={count} value={count}>
              Top {count} stocks
            </option>
          ))}
        </select>
        <select name="rebalance" className="input" defaultValue={rebalance} aria-label="Rebalance">
          <option value="monthly">Every month</option>
          <option value="quarterly">Every 3 months</option>
        </select>
        <select name="capital" className="input" defaultValue={String(capitalRs)} aria-label="Money">
          {CAPITAL_CHOICES.map((amount) => (
            <option key={amount} value={amount}>
              {formatRupeesShort(amount)}
            </option>
          ))}
        </select>
        <FilterSubmitButton pendingLabel="Running...">Run</FilterSubmitButton>
        <p className="text-xs muted sm:col-span-2 lg:col-span-5">{info.description}</p>
      </Form>

      {data.error && <p className="card tone-warn border-transparent text-sm">{data.error}</p>}
      {!data.error && data.stockCount < FEW_STOCKS && (
        <p className="card tone-warn border-transparent text-sm">
          Only {data.stockCount} stocks have price history on file. Run <strong>Admin → Price history, all stocks (backtest)</strong> until it shows
          remaining 0, so the rule can choose from the whole market.
        </p>
      )}

      {!data.error && !result && <p className="card text-sm muted">Not enough price history yet for this rule (it needs about {info.lookbackDays} trading days before the first pick).</p>}

      {result && (
        <>
          <p className="card text-sm">
            <span className="font-semibold">{info.label}, top {topN}, {rebalance === 'monthly' ? 'every month' : 'every 3 months'}:</span> {verdict(result)}
          </p>

          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Rule's return" value={signedPct(result.totalReturnPct)} tone={toneFor(result.totalReturnPct)} note={`${formatRupeesShort(capitalRs)} → ${formatRupeesShort(result.finalValueRs)}`} />
            <Stat label="ASPI, same days" value={signedPct(result.aspiReturnPct)} tone={toneFor(result.aspiReturnPct)} note={`${result.startDate} to ${result.endDate}`} />
            <Stat label="Worst fall from a peak" value={signedPct(result.maxDrawdownPct)} tone={toneFor(result.maxDrawdownPct)} note="How much you would have had to sit through." />
            <Stat
              label="Fees paid"
              value={formatRupeesShort(result.feesRs)}
              note={`Dividends after tax: ${formatRupeesShort(result.dividendsRs)}${result.yearlyReturnPct === null ? '' : ` · ${signedPct(result.yearlyReturnPct)} a year`}`}
            />
          </section>

          <section className="card space-y-2">
            <h2 className="font-semibold">Rule vs the ASPI</h2>
            <ReturnsChart
              points={result.points.map((point) => ({ date: point.date, portfolioPct: point.portfolioPct, aspiPct: point.aspiPct, tbillPct: null }))}
              labels={{ portfolioPct: info.label, aspiPct: 'ASPI' }}
              ariaLabel={`${info.label} rule compared with the ASPI`}
            />
          </section>

          <section className="card space-y-2">
            <h2 className="font-semibold">What it bought</h2>
            <div className="table-scroll">
              <table className="w-full">
                <thead>
                  <tr className="text-xs muted">
                    <th className="table-cell">Date</th>
                    <th className="table-cell">Stocks bought / kept</th>
                    <th className="table-cell text-right">Fees</th>
                    <th className="table-cell text-right">Too thin to buy</th>
                  </tr>
                </thead>
                <tbody>
                  {[...result.rebalances]
                    .reverse()
                    .slice(0, MAX_REBALANCE_ROWS)
                    .map((rebalanceRow) => (
                      <tr key={rebalanceRow.date} className="row-hover">
                        <td className="table-cell whitespace-nowrap">{rebalanceRow.date}</td>
                        <td className="table-cell text-xs">{rebalanceRow.picks.length > 0 ? rebalanceRow.picks.map((symbol) => symbol.split('.')[0]).join(', ') : 'nothing qualified: kept cash'}</td>
                        <td className="table-cell text-right">{formatRupeesShort(rebalanceRow.feesRs)}</td>
                        <td className="table-cell text-right">{rebalanceRow.skippedThin}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <RuleComparisonCard comparison={comparison} />

      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">What a backtest can and cannot tell you</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 muted">
          <li>
            CSE gives about one year of daily prices
            {data.firstDate && data.lastDate ? ` (on file: ${data.firstDate} to ${data.lastDate}, ${data.stockCount} stocks)` : ''}. One year is short: a
            rule can look good or bad by luck. The history grows every trading day.
          </li>
          <li>Only stocks listed today are in the data; companies that were delisted are missing, which flatters every rule a little.</li>
          <li>
            A stock is skipped when its average daily turnover is too small to buy your share within about 5 days without moving the price. Bigger
            amounts of money therefore get fewer choices.
          </li>
          <li>Prices are adjusted only for the splits, bonus and rights issues recorded on the stock pages. Dividends count only when they are on file.</li>
          <li>Trades happen at the closing price of the rebalance day; real fills can be worse in thin stocks.</li>
          <li>Past results do not promise future ones. Use this to rule ideas out, not to prove them.</li>
        </ul>
      </details>
    </div>
  );
}
