// Risk page (/risk): concentration, how easily you could sell, stress tests, your rules, pre-trade check and rebalancing.
import Link from 'next/link';
import FlashMessage from '@/components/FlashMessage';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { loadCandidateExtras, loadScreenerRows } from '@/lib/risk/load';
import { loadRuleChecks } from '@/lib/rules/load';
import { RuleRow } from '@/lib/rules/rules';
import { checkPreTrade } from '@/lib/risk/pretrade';
import { findStockRow, ScreenerRow } from '@/lib/fundamentals/screener';
import { sectorAverages } from '@/lib/fundamentals/explain';
import { RulesPanel } from '@/components/risk/RulesPanel';
import { PreTradeDefaults, PreTradePanel, PreTradeView } from '@/components/risk/PreTradePanel';
import { RebalancePanel } from '@/components/risk/RebalancePanel';
import { DEFAULT_RISK_PCT, maxWeightFromRules, positionSize, rebalance, SizingResult } from '@/lib/risk/sizing';
import { SupabaseClient } from '@supabase/supabase-js';
import { LiquidityLevel, RiskPosition, MAX_SECTOR_WEIGHT_PCT, MAX_STOCK_WEIGHT_PCT, PortfolioRisk, SHARE_OF_DAILY_VOLUME } from '@/lib/risk/portfolio';
import { getScenario, MOVE_PCT_BY_STRENGTH, runScenario, ScenarioResult, SCENARIOS } from '@/lib/risk/scenarios';
import { countSnapshotLists, loadOwnership } from '@/lib/whales/load';
import { summariseOwnership } from '@/lib/whales/concentration';
import { loadQuality } from '@/lib/quality/load';
import { loadGroupsCached } from '@/lib/groups/load';
import { loadConnectionInputs } from '@/lib/connections/load';
import { holdingLinks } from '@/lib/connections/connections';
import { HoldingLinksCard } from '@/components/risk/HoldingLinksCard';
import { loadShareActions } from '@/lib/actions/load';
import { possibleSplits } from '@/lib/actions/actions';
import { loadCloses } from '@/lib/performance/load';
import { addDays, todaySLT } from '@/lib/dates';
import { exposureWarning, GROUP_WARNING_PCT, GroupExposure, groupExposure } from '@/lib/groups/groups';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Risk' };

// Colour-blind-safe pair used across the app: blue = good, orange = bad.
const GOOD_TEXT = 'text-up';
const BAD_TEXT = 'text-down';
const EXAMPLE_MARKET_FALL_PCT = -10;

const LIQUIDITY_TEXT: Record<LiquidityLevel, { label: string; style: string }> = {
  easy: { label: 'Easy to sell', style: 'tone-up' },
  ok: { label: 'Fine', style: 'muted border' },
  slow: { label: 'Slow to sell', style: 'tone-warn' },
  stuck: { label: 'Hard to sell', style: 'tone-down' },
  unknown: { label: 'No volume data', style: 'muted border' },
};

function changeClass(value: number): string {
  if (value > 0) return GOOD_TEXT;
  if (value < 0) return BAD_TEXT;
  return '';
}

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

function days(value: number | null): string {
  if (value === null) return '-';
  if (value < 1) return 'under 1 day';
  return `${formatNumber(Math.ceil(value), 0)} days`;
}

function Bar({ percent, warn }: { percent: number; warn: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
      <div className={`h-full rounded-full transition-all duration-700 ${warn ? 'bg-orange-500' : 'bg-gradient-to-r from-blue-500 to-violet-500'}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

function SummaryCard({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="card">
      <div className="stat-label">{title}</div>
      <div className="stat-value">{value}</div>
      <p className="mt-1 text-xs muted">{note}</p>
    </div>
  );
}

function Summary({ risk }: { risk: PortfolioRisk }) {
  const beta = risk.beta ?? 1;
  const exampleMovePct = beta * EXAMPLE_MARKET_FALL_PCT;
  const effective = risk.effectiveStocks ?? 0;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <SummaryCard title="Portfolio value" value={rupees(risk.totalValue)} note={`${risk.positions.length} holdings at the latest prices.`} />
      <SummaryCard
        title={`If the ASPI falls ${Math.abs(EXAMPLE_MARKET_FALL_PCT)}%`}
        value={rupees((risk.totalValue * exampleMovePct) / 100)}
        note={`Beta ${formatNumber(beta)}: about ${formatNumber(Math.abs(exampleMovePct), 1)}% down.${risk.betaAssumedPct > 0 ? ` (Beta unknown for ${formatNumber(risk.betaAssumedPct, 0)}% of the value; taken as 1.)` : ''}`}
      />
      <SummaryCard
        title="Real diversification"
        value={`${formatNumber(effective, 1)} stocks`}
        note={`Your ${risk.positions.length} holdings behave like ${formatNumber(effective, 1)} equal-sized ones. Big positions count more.`}
      />
      <SummaryCard title="Time to sell everything" value={days(risk.daysToSellAll)} note="Without pushing prices down yourself; the slowest holding decides." />
    </div>
  );
}

function Concentration({ risk }: { risk: PortfolioRisk }) {
  return (
    <section className="grid gap-4 md:grid-cols-2">
      <div className="card space-y-3">
        <h2 className="font-semibold">By stock</h2>
        {risk.positions.map((position) => (
          <div key={position.stockId}>
            <div className="flex justify-between text-sm">
              <Link href={`/stocks/${encodeURIComponent(position.symbol)}`} className="font-medium hover:underline">
                {position.symbol}
              </Link>
              <span className="muted">
                {rupees(position.value)} · {formatNumber(position.weightPct, 1)}%
              </span>
            </div>
            <Bar percent={position.weightPct} warn={position.weightPct > MAX_STOCK_WEIGHT_PCT} />
          </div>
        ))}
        <p className="text-xs muted">Orange = over {MAX_STOCK_WEIGHT_PCT}% in one stock.</p>
      </div>
      <div className="card space-y-3">
        <h2 className="font-semibold">By sector</h2>
        {risk.sectors.map((sector) => (
          <div key={sector.sector}>
            <div className="flex justify-between gap-2 text-sm">
              <span className="font-medium">{sector.sector}</span>
              <span className="whitespace-nowrap muted">{formatNumber(sector.weightPct, 1)}%</span>
            </div>
            <Bar percent={sector.weightPct} warn={sector.weightPct > MAX_SECTOR_WEIGHT_PCT} />
            <div className="mt-0.5 text-xs muted">{sector.symbols.join(', ')}</div>
          </div>
        ))}
        <p className="text-xs muted">Orange = over {MAX_SECTOR_WEIGHT_PCT}% in one sector.</p>
      </div>
    </section>
  );
}

// Stocks that belong to one business group (a listed company holds 20%+ of the others, per the top-20 lists).
function GroupExposureCard({ exposures, listsOnFile }: { exposures: GroupExposure[]; listsOnFile: boolean }) {
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">By business group</h2>
      {exposures.length === 0 && (
        <p className="text-sm muted">
          {listsOnFile
            ? 'None of your stocks belong to the same business group.'
            : 'No top-20 shareholder lists on file yet (Admin → Top-20 shareholders), so groups are not known yet.'}
        </p>
      )}
      {exposures.map((exposure) => (
        <div key={exposure.groupId}>
          <div className="flex justify-between gap-2 text-sm">
            <span className="font-medium">{exposure.groupName} group</span>
            <span className="whitespace-nowrap muted">
              {rupees(exposure.valueRs)} · {formatNumber(exposure.weightPct, 1)}%
            </span>
          </div>
          <Bar percent={exposure.weightPct} warn={exposure.weightPct >= GROUP_WARNING_PCT} />
          <div className="mt-0.5 text-xs muted">{exposure.symbols.join(', ')}</div>
        </div>
      ))}
      <p className="text-xs muted">
        A group = listed companies where one holds 20% or more of another, from the top-20 shareholder lists in their reports. Stocks in one
        group tend to rise and fall together. Orange = {GROUP_WARNING_PCT}% or more in one group.
      </p>
    </section>
  );
}

function Liquidity({ risk }: { risk: PortfolioRisk }) {
  return (
    <section className="card">
      <h2 className="font-semibold">How easily can you sell?</h2>
      <p className="mb-2 text-xs muted">
        Many CSE shares trade very little. Selling more than about {SHARE_OF_DAILY_VOLUME * 100}% of a normal day&apos;s volume tends to push the
        price down, so this counts the trading days you would need at that pace (30-day average volume).
      </p>
      <div className="table-scroll">
        <table className="w-full">
          <thead>
            <tr className="text-xs muted">
              <th className="table-cell">Stock</th>
              <th className="table-cell text-right">Your shares</th>
              <th className="table-cell text-right">Avg shares traded / day</th>
              <th className="table-cell text-right">Days to sell</th>
              <th className="table-cell" />
            </tr>
          </thead>
          <tbody>
            {risk.positions.map((position) => (
              <tr key={position.stockId} className="row-hover">
                <td className="table-cell font-medium">{position.symbol}</td>
                <td className="table-cell text-right">{formatNumber(position.quantity, 0)}</td>
                <td className="table-cell text-right">{formatNumber(position.avgDailyVolume, 0)}</td>
                <td className="table-cell text-right">{days(position.daysToSell)}</td>
                <td className="table-cell">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${LIQUIDITY_TEXT[position.liquidity].style}`} style={{ borderColor: 'var(--line)' }}>
                    {LIQUIDITY_TEXT[position.liquidity].label}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ScenarioPicker({ results, selectedKey }: { results: ScenarioResult[]; selectedKey: string }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {results.map((result) => {
        const selected = result.scenario.key === selectedKey;
        return (
          <Link
            key={result.scenario.key}
            href={`/risk?scenario=${result.scenario.key}#stress`}
            scroll={false}
            className={`card card-interactive block p-3 ${selected ? 'ring-2 ring-blue-600' : ''}`}
          >
            <div className="text-sm font-medium">{result.scenario.label}</div>
            <div className={`text-lg font-bold ${changeClass(result.totalChangeRs)}`}>
              {rupees(result.totalChangeRs)} <span className="text-sm font-medium">({formatPercent(result.totalMovePct)})</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function ScenarioDetail({ result }: { result: ScenarioResult }) {
  return (
    <div className="card space-y-3">
      <div>
        <h3 className="font-semibold">{result.scenario.label}</h3>
        <p className="text-sm muted">{result.scenario.description}</p>
        <p className="mt-1 text-sm">
          Your portfolio: <span className={`font-semibold ${changeClass(result.totalChangeRs)}`}>{rupees(result.totalChangeRs)}</span> (
          {formatPercent(result.totalMovePct)}). Market move used: {formatPercent(result.scenario.marketMovePct)}.
        </p>
        {result.afterVsCostPct !== null && (
          <p className="text-sm">
            After this you would be <span className={`font-semibold ${changeClass(result.afterVsCostPct)}`}>{formatPercent(result.afterVsCostPct)}</span>{' '}
            against what you paid for everything{result.afterVsCostPct >= 0 ? ': still in profit overall.' : ': below your cost.'}
          </p>
        )}
      </div>
      <ul className="space-y-2">
        {result.lines.map((line) => (
          <li key={line.symbol} className="border-t pt-2 text-sm" style={{ borderColor: 'var(--line)' }}>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">{line.symbol}</span>
              <span className={`font-semibold ${changeClass(line.changeRs)}`}>
                {rupees(line.changeRs)} ({formatPercent(line.movePct)})
              </span>
            </div>
            <ul className="mt-1 space-y-0.5 text-xs muted">
              <li>Market move × its beta: {formatPercent(line.marketPart)}</li>
              {line.afterVsCostPct !== null && <li>Afterwards vs what you paid: {formatPercent(line.afterVsCostPct)}</li>}
              {line.reasons.map((reason) => (
                <li key={reason.event}>
                  {reason.event}: <span className={changeClass(reason.movePct)}>{formatPercent(reason.movePct)}</span> ({reason.why})
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function loadTargets(client: SupabaseClient): Promise<Map<number, number>> {
  const { data } = await client.from('holdings').select('stock_id, target_pct').not('target_pct', 'is', null);
  return new Map((data ?? []).map((row) => [row.stock_id as number, Number(row.target_pct)]));
}

function sharesError(usedSuggestedSize: boolean, sizing: SizingResult | null): string {
  if (usedSuggestedSize) return 'Your limits leave no room for this stock: the suggested size is 0 shares.';
  if (sizing && !sizing.ok) return sizing.reason;
  return 'Enter how many shares you want to buy, or a stop price to size the buy.';
}

interface RiskSearchParams {
  scenario?: string;
  message?: string;
  symbol?: string;
  shares?: string;
  price?: string;
  stop?: string;
  risk?: string;
}

// The "Before you buy" check, when the form was submitted.
async function preTradeView(
  client: SupabaseClient,
  params: RiskSearchParams,
  rows: ScreenerRow[],
  holdings: RiskPosition[],
  rules: RuleRow[],
): Promise<{ view: PreTradeView | null; error: string | null }> {
  // A link with only a symbol (from the Ideas page) just fills the form in.
  if (!params.symbol || (!params.shares && !params.stop)) return { view: null, error: null };
  const stock = findStockRow(rows, params.symbol);
  if (!stock) return { view: null, error: `Unknown symbol ${params.symbol}.` };
  const price = params.price ? Number(params.price) : stock.price;
  if (!price || !(price > 0)) return { view: null, error: 'No price known for this stock: enter the price you would pay.' };

  const riskPct = params.risk ? Number(params.risk) : DEFAULT_RISK_PCT;
  let sizing: SizingResult | null = null;
  if (params.stop) {
    const portfolioValue = holdings.reduce((sum, holding) => sum + holding.value, 0);
    const existingValue = holdings.find((holding) => holding.stockId === stock.id)?.value ?? 0;
    sizing = positionSize({ portfolioValue, existingValue, entryPrice: price, stopPrice: Number(params.stop), riskPct, maxWeightPct: maxWeightFromRules(rules) });
  }
  const useSuggestedSize = !params.shares && sizing !== null && sizing.ok;
  let shares = Number(params.shares);
  if (useSuggestedSize && sizing?.ok) shares = sizing.size.suggestedShares;
  if (!(shares > 0)) return { view: null, error: sharesError(useSuggestedSize, sizing) };

  const extras = await loadCandidateExtras(client, stock.id);
  const prices = new Map<number, number>();
  for (const row of rows) {
    if (row.price !== null) prices.set(row.id, row.price);
  }
  const result = checkPreTrade({ stock, shares, price, avgDailyVolume: extras.avgDailyVolume, holdings, rules, prices });
  const view: PreTradeView = { stock, shares, price, result, extras, sector: sectorAverages(rows, stock.sector), sizing, riskPct, sharesFromSizing: useSuggestedSize };
  return { view, error: null };
}

// One warning per held stock whose latest top-20 list shows few freely traded shares.
async function ownershipWarnings(client: SupabaseClient, positions: { stockId: number; symbol: string }[]): Promise<string[]> {
  const ownership = await loadOwnership(client, positions.map((position) => position.stockId));
  const warnings: string[] = [];
  for (const position of positions) {
    const list = ownership.get(position.stockId);
    if (!list) continue;
    const summary = summariseOwnership(list.asOf, list.holders, list.publicHoldingPct, position.symbol);
    if (summary.warning) warnings.push(summary.warning);
  }
  return warnings;
}

// Red flags in the latest reports of the stocks you hold (cash not backing profit, distress zone ...).
async function qualityWarnings(client: SupabaseClient, positions: { stockId: number; symbol: string }[]): Promise<string[]> {
  const quality = await loadQuality(client, positions.map((position) => position.stockId));
  const warnings: string[] = [];
  for (const position of positions) {
    const report = quality.get(position.stockId);
    if (!report) continue;
    if (report.altman?.zone === 'distress') {
      warnings.push(`${position.symbol}: Altman Z ${report.altman.z.toFixed(2)}, in the distress zone (report to ${report.periodEnd}).`);
    }
    for (const flag of report.flags) {
      if (flag.severity === 'warn') warnings.push(`${position.symbol}: ${flag.text}`);
    }
  }
  return warnings;
}

const SPLIT_CHECK_DAYS = 120;

// Held stocks whose price jumped like a split / consolidation that isn't recorded: the holding and its profit look wrong until it is.
async function splitWarnings(client: SupabaseClient, positions: { stockId: number; symbol: string }[]): Promise<string[]> {
  const stockIds = positions.map((position) => position.stockId);
  const [closes, actions] = await Promise.all([loadCloses(client, stockIds, addDays(todaySLT(), -SPLIT_CHECK_DAYS)), loadShareActions(client, stockIds)]);
  const warnings: string[] = [];
  for (const position of positions) {
    for (const jump of possibleSplits(closes.get(position.stockId) ?? [], actions.get(position.stockId) ?? [])) {
      const looksLike = jump.kind === 'split' ? `a ${jump.newShares}-for-1 split` : `a 1-for-${jump.perHeld} consolidation`;
      warnings.push(`${position.symbol}: price moved ${jump.changePct.toFixed(0)}% on ${jump.date}, which looks like ${looksLike}. Record it on the stock page so your holding and profit stay right.`);
    }
  }
  return warnings;
}

export default async function RiskPage({ searchParams }: { searchParams: Promise<RiskSearchParams> }) {
  const params = await searchParams;
  const { client } = await getCurrentUser();
  // These don't depend on your holdings, so they start right away and run while the portfolio is checked.
  const independentLoad = Promise.all([loadGroupsCached(), countSnapshotLists(client), loadTargets(client), loadConnectionInputs()]);
  const rows = await loadScreenerRows();
  const { checks, risk } = await loadRuleChecks(client, undefined, rows);
  // Plus: stocks whose top-20 list shows very concentrated ownership, and red flags in their latest reports.
  const [{ view, error }, ownershipNotes, qualityNotes, splitNotes, [groupData, listsOnFile, targets, connectionInputs]] = await Promise.all([
    preTradeView(client, params, rows, risk.positions, checks.map((check) => check.rule)),
    ownershipWarnings(client, risk.positions),
    qualityWarnings(client, risk.positions),
    splitWarnings(client, risk.positions),
    independentLoad,
  ]);
  const defaults: PreTradeDefaults = {
    symbol: params.symbol ?? '',
    shares: params.shares ?? '',
    price: params.price ?? '',
    stop: params.stop ?? '',
    risk: params.risk ?? '',
  };

  if (risk.positions.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="page-title">Risk</h1>
        <FlashMessage message={params.message} />
        <p className="card text-sm muted">
          Add your holdings on the{' '}
          <Link href="/portfolio" className="underline">
            Portfolio
          </Link>{' '}
          page to see how concentrated, how easy to sell and how exposed to the economy your money is.
        </p>
        <PreTradePanel view={view} error={error} defaults={defaults} />
        <RulesPanel checks={checks} />
      </div>
    );
  }

  const selected = getScenario(params.scenario);
  const results = SCENARIOS.map((scenario) => runScenario(scenario, risk.positions));
  const selectedResult = results.find((result) => result.scenario.key === selected.key) ?? results[0];
  const exposures = groupExposure(
    risk.positions.map((position) => ({ stockId: position.stockId, symbol: position.symbol, valueRs: position.value })),
    groupData.groups,
  );
  const groupNotes = exposures.map(exposureWarning).filter((note): note is string => note !== null);
  const warnings = [...splitNotes, ...risk.warnings, ...groupNotes, ...ownershipNotes, ...qualityNotes];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Risk</h1>
        <p className="mt-1 text-sm muted">
          What could go wrong with your portfolio before it happens: how concentrated it is, how easily you could sell, what common
          Sri Lankan shocks would do to it, and whether you are keeping your own rules.
        </p>
      </div>
      <FlashMessage message={params.message} />

      <Summary risk={risk} />

      {warnings.length > 0 ? (
        <section className="card space-y-2 !border-orange-500/40">
          <h2 className="font-semibold">Worth a look</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="card text-sm">No big risk flags: no stock over {MAX_STOCK_WEIGHT_PCT}%, no sector over {MAX_SECTOR_WEIGHT_PCT}%, nothing hard to sell.</p>
      )}

      <PreTradePanel view={view} error={error} defaults={defaults} />
      <RulesPanel checks={checks} />
      <RebalancePanel plan={rebalance(risk, targets)} />
      <Concentration risk={risk} />
      <GroupExposureCard exposures={exposures} listsOnFile={listsOnFile > 0} />
      <HoldingLinksCard
        pairs={holdingLinks(
          risk.positions.map((position) => ({ stockId: position.stockId, symbol: position.symbol, weightPct: position.weightPct })),
          connectionInputs,
        )}
        holdingCount={risk.positions.length}
      />
      <Liquidity risk={risk} />

      <section id="stress" className="space-y-3 scroll-mt-4">
        <div>
          <h2 className="font-semibold">Stress tests: what if...?</h2>
          <p className="text-sm muted">
            Pick a scenario to see the effect on each holding. Each stock moves by the market move × its beta, plus{' '}
            {MOVE_PCT_BY_STRENGTH[1]}/{MOVE_PCT_BY_STRENGTH[2]}/{MOVE_PCT_BY_STRENGTH[3]}% for a mild/clear/strong effect on its sector (same
            sector rules as the Economy section on stock pages). Rough estimates to show where you are exposed, not forecasts.
          </p>
        </div>
        <ScenarioPicker results={results} selectedKey={selectedResult.scenario.key} />
        <ScenarioDetail result={selectedResult} />
      </section>
    </div>
  );
}
