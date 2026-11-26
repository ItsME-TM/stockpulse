// Risk page panel: check a trade before placing it (size, fees, liquidity, rules, signal).
import Form from 'next/form';
import Link from 'next/link';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { explainKeyNumbers, SectorAverages } from '@/lib/fundamentals/explain';
import { CandidateExtras } from '@/lib/risk/load';
import { PreTradeResult, TYPICAL_FEE_RATE } from '@/lib/risk/pretrade';
import { MAX_SECTOR_WEIGHT_PCT, MAX_STOCK_WEIGHT_PCT } from '@/lib/risk/portfolio';
import { SIGNAL_LABELS } from '@/lib/notify/explain';
import FilterSubmitButton from '@/components/FilterSubmitButton';
import { DEFAULT_RISK_PCT, SizingResult } from '@/lib/risk/sizing';

const BIG_ORDER_PCT = 20; // an order above this share of a normal day's volume moves the price against you

export interface PreTradeView {
  stock: ScreenerRow;
  shares: number;
  price: number;
  result: PreTradeResult;
  extras: CandidateExtras;
  sector: SectorAverages;
  sizing: SizingResult | null; // when a stop price was given
  riskPct: number;
  sharesFromSizing: boolean; // shares left blank, so the suggested size was used
}

export interface PreTradeDefaults {
  symbol: string;
  shares: string;
  price: string;
  stop: string;
  risk: string;
}

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

// Plain-language points to weigh, worst first. Warnings are orange, the rest neutral.
function pointsToConsider(view: PreTradeView): { text: string; warn: boolean }[] {
  const { result, extras } = view;
  const points: { text: string; warn: boolean }[] = [];
  for (const rule of result.newlyBrokenRules) points.push({ text: `Breaks your rule: ${rule}`, warn: true });
  for (const flag of extras.riskFlags) points.push({ text: `Activity scanner: ${flag}. Be careful buying on rumours.`, warn: true });
  if (result.weightAfterPct > MAX_STOCK_WEIGHT_PCT) {
    points.push({ text: `This would make ${view.stock.symbol} ${formatNumber(result.weightAfterPct, 0)}% of your portfolio (many investors stay under ${MAX_STOCK_WEIGHT_PCT}%).`, warn: true });
  }
  if (result.sectorAfterPct !== null && result.sectorAfterPct > MAX_SECTOR_WEIGHT_PCT) {
    points.push({ text: `${view.stock.sector} would be ${formatNumber(result.sectorAfterPct, 0)}% of your portfolio.`, warn: true });
  }
  if (result.tradeVsDailyVolumePct !== null && result.tradeVsDailyVolumePct > BIG_ORDER_PCT) {
    points.push({
      text: `Your order is ${formatNumber(result.tradeVsDailyVolumePct, 0)}% of a normal day's volume: buying it all at once will likely push the price up. Consider buying over several days.`,
      warn: true,
    });
  }
  if (result.liquidityAfter === 'stuck' || result.liquidityAfter === 'slow') {
    points.push({ text: `Selling your whole position later would take about ${Math.ceil(result.daysToSellAfter ?? 0)} trading days.`, warn: result.liquidityAfter === 'stuck' });
  }
  if (result.worstScenario) {
    points.push({
      text: `Worst stress test for this stock: ${result.worstScenario.label}, about ${formatPercent(result.worstScenario.movePct)} (${rupees(result.worstScenario.lossRs)} on this buy).`,
      warn: false,
    });
  }
  return points;
}

function SizingBlock({ view }: { view: PreTradeView }) {
  const sizing = view.sizing;
  if (!sizing) return null;
  if (!sizing.ok) return <p className="text-sm text-down">Position size: {sizing.reason}</p>;
  const size = sizing.size;
  const limitText =
    size.limitedBy === 'weight'
      ? `Your stock limit allows ${formatNumber(size.sharesByWeight, 0)}, fewer than the ${formatNumber(size.sharesByRisk, 0)} your risk budget allows.`
      : `Risk budget: ${rupees(size.riskBudgetRs)} (${formatNumber(view.riskPct, 1)}% of your portfolio) ÷ ${rupees(size.lossPerShare)} lost per share at the stop.`;
  return (
    <div className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--line)' }}>
      <h3 className="font-semibold">Position size</h3>
      <p>
        Buy at most <span className="font-semibold">{formatNumber(size.suggestedShares, 0)} shares</span> (about {rupees(size.cost)}). If it falls to
        your stop you lose about {rupees(size.lossIfStopped)}, fees included.
      </p>
      <p className="text-xs muted">{limitText}</p>
      {view.sharesFromSizing && <p className="text-xs muted">The check below uses this size because you left Shares blank.</p>}
    </div>
  );
}

function Results({ view }: { view: PreTradeView }) {
  const { result, extras, stock } = view;
  const points = pointsToConsider(view);
  const valuation = explainKeyNumbers(stock, view.sector).slice(0, 3);
  const signal = extras.signal ? (SIGNAL_LABELS[extras.signal] ?? extras.signal) : null;

  return (
    <div className="space-y-3">
      <SizingBlock view={view} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-4">
        <div>
          <dt className="text-xs muted">Cost with fees</dt>
          <dd className="font-medium">{rupees(result.totalCost)}</dd>
          <dd className="text-xs muted">fees about {rupees(result.fees)}</dd>
        </div>
        <div>
          <dt className="text-xs muted">Break-even rise</dt>
          <dd className="font-medium">+{formatNumber(result.breakEvenPct, 2)}%</dd>
          <dd className="text-xs muted">to cover buying and selling fees</dd>
        </div>
        <div>
          <dt className="text-xs muted">Share of your portfolio</dt>
          <dd className="font-medium">
            {formatNumber(result.weightBeforePct, 1)}% → {formatNumber(result.weightAfterPct, 1)}%
          </dd>
          {result.sectorAfterPct !== null && <dd className="text-xs muted">{stock.sector}: {formatNumber(result.sectorAfterPct, 0)}%</dd>}
        </div>
        <div>
          <dt className="text-xs muted">Days to sell it all later</dt>
          <dd className="font-medium">{result.daysToSellAfter === null ? '-' : Math.max(1, Math.ceil(result.daysToSellAfter))}</dd>
          {result.tradeVsDailyVolumePct !== null && <dd className="text-xs muted">order = {formatNumber(result.tradeVsDailyVolumePct, 0)}% of a day&apos;s volume</dd>}
        </div>
      </dl>

      {signal && (
        <p className="text-sm">
          AI signal ({extras.signalDate}): <span className="font-semibold">{signal}</span>
          {extras.action ? ` · ${extras.action}` : ''}
        </p>
      )}

      {points.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Points to weigh</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {points.map((point) => (
              <li key={point.text} className={point.warn ? 'text-down' : ''}>
                {point.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {valuation.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Valuation</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {valuation.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs muted">
        Fees use a typical {formatNumber(TYPICAL_FEE_RATE * 100, 2)}% each way; your broker&apos;s contract note has the exact amount. More on{' '}
        <Link href={`/stocks/${encodeURIComponent(stock.symbol)}`} className="underline">
          {stock.symbol}
        </Link>
        .
      </p>
    </div>
  );
}

// "Before you buy" form + results. The form uses GET, so a check can be bookmarked or shared.
export function PreTradePanel({ view, error, defaults }: { view: PreTradeView | null; error: string | null; defaults: PreTradeDefaults }) {
  return (
    <section id="check" className="card space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-semibold">Before you buy</h2>
        <p className="text-sm muted">
          Check a buy against your portfolio, your rules and the stress tests before you place the order. Add the price that would prove
          you wrong (stop) to get a position size; leave Shares blank to use it.
        </p>
      </div>
      <Form action="/risk" scroll={false} className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <input name="symbol" className="input" placeholder="Symbol (JKH)" defaultValue={defaults.symbol} required />
        <input name="shares" type="number" step="any" min="1" className="input" placeholder="Shares" defaultValue={defaults.shares} />
        <input name="price" type="number" step="any" min="0" className="input" placeholder="Price (blank = last)" defaultValue={defaults.price} />
        <input name="stop" type="number" step="any" min="0" className="input" placeholder="Stop price (optional)" defaultValue={defaults.stop} />
        <input
          name="risk"
          type="number"
          step="any"
          min="0.1"
          max="5"
          className="input"
          placeholder={`Risk % (${DEFAULT_RISK_PCT})`}
          title="How much of your portfolio you accept to lose if the stop is hit"
          defaultValue={defaults.risk}
        />
        <FilterSubmitButton pendingLabel="Checking...">Check this buy</FilterSubmitButton>
      </Form>
      {error && <p className="text-sm text-down">{error}</p>}
      {view && <Results view={view} />}
    </section>
  );
}
