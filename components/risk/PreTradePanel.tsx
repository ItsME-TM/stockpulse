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

const BIG_ORDER_PCT = 20; // an order above this share of a normal day's volume moves the price against you

export interface PreTradeView {
  stock: ScreenerRow;
  shares: number;
  price: number;
  result: PreTradeResult;
  extras: CandidateExtras;
  sector: SectorAverages;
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

function Results({ view }: { view: PreTradeView }) {
  const { result, extras, stock } = view;
  const points = pointsToConsider(view);
  const valuation = explainKeyNumbers(stock, view.sector).slice(0, 3);
  const signal = extras.signal ? (SIGNAL_LABELS[extras.signal] ?? extras.signal) : null;

  return (
    <div className="space-y-3">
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
              <li key={point.text} className={point.warn ? 'text-orange-700' : ''}>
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
export function PreTradePanel({ view, error, defaults }: { view: PreTradeView | null; error: string | null; defaults: { symbol: string; shares: string; price: string } }) {
  return (
    <section id="check" className="card space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-semibold">Before you buy</h2>
        <p className="text-sm muted">Check a buy against your portfolio, your rules and the stress tests before you place the order.</p>
      </div>
      <Form action="/risk" scroll={false} className="grid gap-2 sm:grid-cols-4">
        <input name="symbol" className="input" placeholder="Symbol (JKH)" defaultValue={defaults.symbol} required />
        <input name="shares" type="number" step="any" min="1" className="input" placeholder="Shares" defaultValue={defaults.shares} required />
        <input name="price" type="number" step="any" min="0" className="input" placeholder="Price (blank = last)" defaultValue={defaults.price} />
        <FilterSubmitButton pendingLabel="Checking...">Check this buy</FilterSubmitButton>
      </Form>
      {error && <p className="text-sm text-orange-700">{error}</p>}
      {view && <Results view={view} />}
    </section>
  );
}
