// Stock page (/stocks/JKH.N0000): today's signal (folded; open it for the why), price chart with averages, bands, volume and RSI,
// this stock's signal accuracy, key numbers, results, events, director dealings and signal history.
import { notFound } from 'next/navigation';
import Form from 'next/form';
import FlashMessage from '@/components/FlashMessage';
import BackLink from '@/components/BackLink';
import { getCurrentUser } from '@/lib/db/session';
import { formatNumber, formatPercent } from '@/lib/db/queries';
import { NewsItem } from '@/components/NewsItem';
import { TechnicalChart } from '@/components/TechnicalChart';
import { AccuracyChart } from '@/components/AccuracyChart';
import { technicalSeries } from '@/lib/indicators/series';
import { QuarterlyResultsChart } from '@/components/QuarterlyResultsChart';
import { quarterlyResults } from '@/lib/fundamentals/quarters';
import { HolderHistoryChart } from '@/components/HolderHistoryChart';
import { holderHistory } from '@/lib/whales/history';
import { gradeVsMarket, groupBy, OutcomeRow } from '@/lib/scoring/accuracy';
import { holdBandPct } from '@/lib/scoring/scores';
import { SignalBadge } from '@/components/SignalBadge';
import { explainAnalysis, scoreSentence } from '@/lib/notify/explain';
import { loadRecentMacroEvents } from '@/lib/macro/events';
import { stockExposure } from '@/lib/macro/exposure';
import { addDays, todaySLT } from '@/lib/dates';
import { KeyNumbersCard, LatestReport } from '@/components/KeyNumbersCard';
import { loadScreenerSourcesCached } from '@/lib/fundamentals/load';
import { buildScreenerRow } from '@/lib/fundamentals/screener';
import { sectorAverages } from '@/lib/fundamentals/explain';
import { loadDealings } from '@/lib/directors/load';
import { summariseByStock } from '@/lib/directors/dealings';
import { DirectorDealingsCard } from '@/components/DirectorDealingsCard';
import { ResultsCard } from '@/components/ResultsCard';
import { loadLatestResults } from '@/lib/fundamentals/results-load';
import { BigHoldersCard } from '@/components/BigHoldersCard';
import { QualityCard } from '@/components/QualityCard';
import { loadQuality } from '@/lib/quality/load';
import { loadGroupsCached } from '@/lib/groups/load';
import { membershipSentence } from '@/lib/groups/groups';
import { ShareActionsCard } from '@/components/ShareActionsCard';
import { loadShareActions } from '@/lib/actions/load';
import { adjustCloses, possibleSplits } from '@/lib/actions/actions';
import { loadOwnership, loadWhales } from '@/lib/whales/load';
import { summariseOwnership } from '@/lib/whales/concentration';
import { followedHolderKeys } from '@/lib/whales/match';
import { TradeForm } from '@/components/TradeForm';
import { ValueCard } from '@/components/ValueCard';
import { stockValue } from '@/lib/fundamentals/value';
import { ConnectionsCard } from '@/components/ConnectionsCard';
import NumberPop from '@/components/NumberPop';
import { connectionsFor } from '@/lib/connections/connections';
import { loadConnectionInputs } from '@/lib/connections/load';

export const dynamic = 'force-dynamic';

const CHART_DAYS = 180;
const WARMUP_DAYS = 200; // extra older days so the 50-day and 200-day averages are already drawn at the left edge of the chart
const SIGNAL_ORDER = ['STRONG_BUY', 'BUY', 'HOLD', 'SELL', 'STRONG_SELL'];
const NEWS_LIMIT = 30;
const HISTORY_LIMIT = 30;
const ACTIVITY_DAYS = 30;
const DEALINGS_DAYS = 365;
const ANNOUNCED_ISSUE_DAYS = 120; // rights / scrip notices this recent are shown until the action is recorded

function bulletList(items: unknown) {
  const list = Array.isArray(items) ? (items as string[]) : [];
  if (list.length === 0) return <p className="text-sm muted">-</p>;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {list.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Browser tab shows the stock, e.g. "JKH.N0000 · StockPulse LK".
export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  return { title: decodeURIComponent(symbol).toUpperCase() };
}

export default async function StockDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ symbol: string }>;
  searchParams: Promise<{ message?: string; trade?: string }>;
}) {
  const { symbol: rawSymbol } = await params;
  const { message, trade } = await searchParams;
  const symbol = decodeURIComponent(rawSymbol);
  const { client, user } = await getCurrentUser();

  const { data: stock } = await client.from('stocks').select('id, symbol, name, sector').eq('symbol', symbol).maybeSingle();
  if (!stock) notFound();

  // Everything below needs only the stock id, so all of it starts now and runs at the same time (one wait instead of
  // five in a row: each wait is a round trip to the database).
  const keyNumbersLoad = Promise.all([
    loadScreenerSourcesCached(),
    client
      .from('financial_reports')
      .select('report_id, title, url, period_end, status, error, months, eps_cumulative, eps_cumulative_prior, nav_per_share')
      .eq('stock_id', stock.id)
      .order('period_end', { ascending: false })
      .limit(5),
    client.from('stock_stats').select('high_52w, low_52w, shares_issued, beta_spsl').eq('stock_id', stock.id).maybeSingle(),
    loadDealings(client, { since: addDays(todaySLT(), -DEALINGS_DAYS), stockIds: [stock.id] }),
    loadLatestResults(client, [stock.id]),
  ]);
  // Charts: the last three years of reports (single quarters are worked out from them) and every top-20 list.
  const historyLoad = Promise.all([
    client
      .from('financial_reports')
      .select('period_end, months, revenue_cumulative, revenue_cumulative_prior, profit_cumulative, profit_cumulative_prior')
      .eq('stock_id', stock.id)
      .in('status', ['ok', 'manual'])
      .order('period_end', { ascending: false })
      .limit(16),
    client.from('shareholder_snapshots').select('as_of, holder_key, holder_name, pct').eq('stock_id', stock.id).lte('rank', 20).order('as_of'),
  ]);
  const holdersLoad = Promise.all([
    loadOwnership(client, [stock.id]),
    loadWhales(client),
    loadQuality(client, [stock.id]),
    loadGroupsCached(),
  ]);
  const settingsLoad = client.from('user_settings').select('tbill_rate_pct').maybeSingle(); // your T-bill rate, for the value card
  // Connections (cached, shared) and what the company does (a separate read: the column only exists after migration 0018).
  const connectionsLoad = Promise.all([loadConnectionInputs(), client.from('stocks').select('business_summary').eq('id', stock.id).maybeSingle()]);
  const shareActionsLoad = Promise.all([
    loadShareActions(client, [stock.id]),
    client.from('share_action_applied').select('action_id'),
    client
      .from('corporate_events')
      .select('kind, announced_on, url')
      .eq('stock_id', stock.id)
      .in('kind', ['rights', 'scrip'])
      .gte('announced_on', addDays(todaySLT(), -ANNOUNCED_ISSUE_DAYS))
      .order('announced_on', { ascending: false }),
  ]);

  const [{ data: prices }, { data: analyses }, { data: latestAnalysis }, { data: indicators }, { data: holding }, { data: links }, { data: outcomes }, { data: activity }, macroEvents] = await Promise.all([
    client.from('price_daily').select('trade_date, close, volume').eq('stock_id', stock.id).order('trade_date', { ascending: false }).limit(CHART_DAYS + WARMUP_DAYS),
    // The history only needs a few columns; the full row (with the AI inputs and news) only for the newest analysis.
    client.from('stock_analysis').select('id, analysis_date, signal, confidence, final_score').eq('stock_id', stock.id).order('analysis_date', { ascending: false }).limit(HISTORY_LIMIT),
    client.from('stock_analysis').select('*').eq('stock_id', stock.id).order('analysis_date', { ascending: false }).limit(1).maybeSingle(),
    client.from('indicators_daily').select('*').eq('stock_id', stock.id).order('trade_date', { ascending: false }).limit(1).maybeSingle(),
    client.from('holdings').select('quantity, avg_cost').eq('stock_id', stock.id).maybeSingle(),
    client
      .from('article_stock_links')
      .select('relevance, news_articles!inner(id, title, url, source, published_at, article_summaries(summary, sentiment, impact))')
      .eq('stock_id', stock.id)
      .order('news_articles(published_at)', { ascending: false })
      .limit(NEWS_LIMIT),
    client.from('prediction_outcomes').select('hit_5d, hit_20d, ret_5d, ret_20d, aspi_ret_5d, stock_analysis!inner(stock_id, signal, atr:inputs_snapshot->indicators->atr14, close:inputs_snapshot->price->last_close)').eq('stock_analysis.stock_id', stock.id),
    client
      .from('activity_signals')
      .select('trade_date, signal_type, severity, risk_level, details')
      .eq('stock_id', stock.id)
      .gte('trade_date', addDays(todaySLT(), -ACTIVITY_DAYS))
      .order('trade_date', { ascending: false }),
    loadRecentMacroEvents(client),
  ]);

  // Key numbers: this stock's screener row, sector medians, and the report the numbers came from.
  const [screenerSources, { data: reportRows }, { data: statsRow }, dealings, latestResults] = await keyNumbersLoad;
  const [{ data: quarterReports }, { data: snapshotRows }] = await historyLoad;
  const quarters = quarterlyResults((quarterReports ?? []).reverse());
  const holdersOverTime = holderHistory(snapshotRows ?? []);
  const dealingSummary = summariseByStock(dealings)[0] ?? null;
  const { data: settings } = await settingsLoad;
  const [connectionInputs, { data: profile }] = await connectionsLoad;
  const connections = connectionsFor(stock.id, connectionInputs);

  // Big holders: the newest top-20 list, and which of those holders you follow on the Whales tab.
  const [ownershipByStock, whales, qualityByStock, groupData] = await holdersLoad;
  const quality = qualityByStock.get(stock.id) ?? null;
  const membership = groupData.groups.get(stock.id);
  const parentSymbol = membership?.parent ? (groupData.symbols.get(membership.parent.parentId) ?? null) : null;
  const groupLine = membership ? membershipSentence(membership, parentSymbol) : null;
  const ownership = ownershipByStock.get(stock.id) ?? null;
  const ownershipSummary = ownership ? summariseOwnership(ownership.asOf, ownership.holders, ownership.publicHoldingPct, stock.symbol) : null;
  const followedKeys = ownership ? followedHolderKeys(ownership.holders, whales) : new Map<string, string>();
  const screenerRows = screenerSources.map((source) => buildScreenerRow(source, todaySLT()));
  const keyRow = screenerRows.find((row) => row.id === stock.id) ?? null;
  // Show the report the figures came from; before anything is read, the newest one listed.
  const usedReport = (reportRows ?? []).find((row) => ['ok', 'manual'].includes(row.status)) ?? reportRows?.[0] ?? null;
  const latestReport: LatestReport | null = usedReport
    ? {
        ...usedReport,
        months: numberOrNull(usedReport.months),
        eps_cumulative: numberOrNull(usedReport.eps_cumulative),
        eps_cumulative_prior: numberOrNull(usedReport.eps_cumulative_prior),
        nav_per_share: numberOrNull(usedReport.nav_per_share),
      }
    : null;
  const priceRange = {
    high52w: numberOrNull(statsRow?.high_52w),
    low52w: numberOrNull(statsRow?.low_52w),
    sharesIssued: numberOrNull(statsRow?.shares_issued),
    betaSpsl: numberOrNull(statsRow?.beta_spsl),
  };

  // Splits, bonus and rights issues: recorded ones adjust older prices; unrecorded jumps are pointed out.
  const [actionsByStock, { data: appliedRows }, { data: issueRows }] = await shareActionsLoad;
  const shareActions = actionsByStock.get(stock.id) ?? [];
  const priceRows = (prices ?? []).filter((row) => row.close !== null).reverse();
  const fullSeries: [string, number][] = priceRows.map((row) => [row.trade_date, Number(row.close)] as [string, number]);
  const rawSeries = fullSeries.slice(-CHART_DAYS); // the warm-up days only feed the averages
  const adjustedSeries = adjustCloses(fullSeries, shareActions);
  const technicalPoints = technicalSeries(
    adjustedSeries.map(([date, close], index) => ({ date, close, volume: numberOrNull(priceRows[index].volume) })),
    CHART_DAYS,
  );
  const unexplainedJumps = possibleSplits(rawSeries, shareActions);
  // An announcement is only shown until an action of that kind is recorded after it.
  const announcedIssues = (issueRows ?? [])
    .filter((issue) => !shareActions.some((action) => action.kind === issue.kind && action.exDate >= (issue.announced_on ?? '')))
    .map((issue) => ({ kind: issue.kind, announcedOn: issue.announced_on, url: issue.url }));
  const today = latestAnalysis;
  const lastClose = technicalPoints.at(-1)?.close ?? null;
  const pnl = holding && lastClose ? ((lastClose - Number(holding.avg_cost)) / Number(holding.avg_cost)) * 100 : null;

  const explanation = today
    ? explainAnalysis({ ...today, symbol: stock.symbol, name: stock.name, previousSignal: analyses?.[1]?.signal, isHolding: Boolean(holding) })
    : null;
  const exposure = stockExposure(stock.symbol, stock.sector, macroEvents);

  // This stock's past signals, graded against the ASPI, grouped by signal for the accuracy chart.
  const outcomeRows: OutcomeRow[] = (outcomes ?? []).map((row: any) => {
    const analysis = Array.isArray(row.stock_analysis) ? row.stock_analysis[0] : row.stock_analysis;
    const outcome: OutcomeRow = {
      signal: analysis?.signal ?? 'HOLD',
      confidence: null,
      model: null,
      symbol: stock.symbol,
      ret_5d: numberOrNull(row.ret_5d),
      ret_20d: numberOrNull(row.ret_20d),
      aspi_ret_5d: numberOrNull(row.aspi_ret_5d),
      hit_5d: row.hit_5d,
      hit_20d: row.hit_20d,
    };
    return gradeVsMarket(outcome, holdBandPct(numberOrNull(analysis?.atr), numberOrNull(analysis?.close), 5));
  });
  const scored = outcomeRows.filter((row) => row.hit_5d !== null);
  const hits = scored.filter((row) => row.hit_5d).length;
  const accuracyBySignal = groupBy(
    outcomeRows.filter((row) => row.hit_5d !== null || row.hit_20d !== null),
    (row) => row.signal,
  ).sort((a, b) => SIGNAL_ORDER.indexOf(a.label) - SIGNAL_ORDER.indexOf(b.label));
  const signalMarkers = (analyses ?? []).map((row) => ({ date: row.analysis_date, signal: row.signal }));

  const indicatorRows: [string, string][] = indicators
    ? [
        ['RSI(14)', formatNumber(indicators.rsi14, 1)],
        ['SMA20 / SMA50 / SMA200', `${formatNumber(indicators.sma20)} / ${formatNumber(indicators.sma50)} / ${formatNumber(indicators.sma200)}`],
        ['MACD / signal', `${formatNumber(indicators.macd)} / ${formatNumber(indicators.macd_signal)}`],
        ['Volume vs 20d avg', `${formatNumber(indicators.vol_ratio_20d, 1)}x`],
        ['From 52w high / low', `${formatPercent(indicators.pct_from_52w_high)} / ${formatPercent(indicators.pct_from_52w_low)}`],
        ['ATR(14)', formatNumber(indicators.atr14)],
      ]
    : [];

  return (
    <div className="space-y-6">
      <BackLink fallbackHref="/screener" fallbackLabel="the Screener" />
      <header className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="page-title">{stock.symbol}</h1>
          <p className="text-sm muted">
            {stock.name}
            {stock.sector ? ` · ${stock.sector}` : ''}
          </p>
        </div>
        <SignalBadge signal={today?.signal} />
        {today?.confidence !== null && today?.confidence !== undefined && <span className="text-sm muted">confidence {Math.round(today.confidence * 100)}%</span>}
        <div className="ml-auto text-right">
          <div className="stat-value">
            <NumberPop value={formatNumber(lastClose)} />
          </div>
          {pnl !== null && <div className="text-sm muted">your P&amp;L {formatPercent(pnl)}</div>}
        </div>
      </header>

      <FlashMessage message={message} />

      <TradeForm
        symbol={stock.symbol}
        returnTo={`/stocks/${encodeURIComponent(stock.symbol)}`}
        lastClose={lastClose}
        heldQuantity={holding ? Number(holding.quantity) : null}
        today={todaySLT()}
        side={trade === 'sell' ? 'sell' : 'buy'}
        open={trade === 'buy' || trade === 'sell'}
      />

      <Form action="/compare" className="flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="a" value={stock.symbol} />
        <label htmlFor="compare-with" className="muted">
          Compare with
        </label>
        <input id="compare-with" name="b" className="input w-36" placeholder="e.g. HAYL" required />
        <button type="submit" className="btn">
          Compare
        </button>
      </Form>

      {today && (
        // Folded by default: the badge and score are enough at a glance; open it for the reasons.
        <details className="card group">
          <summary className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">Today&apos;s signal</span>
            <SignalBadge signal={today.signal} />
            {today.confidence !== null && today.confidence !== undefined && <span className="text-sm muted">confidence {Math.round(today.confidence * 100)}%</span>}
            <span className="text-sm muted">score {formatNumber(today.final_score, 0)} · {today.analysis_date}</span>
            <span className="ml-auto text-xs muted group-open:hidden">Show why</span>
            <span className="ml-auto hidden text-xs muted group-open:inline">Hide</span>
          </summary>
          <div className="mt-4 space-y-4">
            <section className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3">
                <h2 className="font-semibold">Today&apos;s analysis ({today.analysis_date})</h2>
                <p className="text-sm">{today.news_summary}</p>
                <p className="text-sm muted">{today.outlook}</p>
                {today.model === 'quant-only' && <p className="text-xs text-down">Quant-only: the LLM budget or model was unavailable for this run.</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold">Bull points</h3>
                    {bulletList(today.bull_points)}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">Bear points</h3>
                    {bulletList(today.bear_points)}
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Risks</h3>
                  {bulletList(today.risks)}
                </div>
              </div>
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold">If you hold it</h3>
                  <p className="text-sm">{today.action_for_holder ?? '-'}</p>
                </div>
                <div>
                  <h3 className="text-sm font-semibold">If you do not hold it</h3>
                  <p className="text-sm">{today.action_for_new_buyer ?? '-'}</p>
                </div>
                <p className="text-sm">
                  Support {formatNumber(today.support)} · Resistance {formatNumber(today.resistance)}
                </p>
                <p className="text-xs muted">
                  Score {formatNumber(today.final_score, 0)} (quant {formatNumber(today.quant_score, 0)}) · model {today.model}
                </p>
                <div className="table-scroll">
                  <table className="w-full">
                    <tbody>
                      {indicatorRows.map(([label, value]) => (
                        <tr key={label}>
                          <td className="table-cell muted">{label}</td>
                          <td className="table-cell text-right">{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs muted">AI-generated research aid, not financial advice.</p>
              </div>
            </section>

            {explanation && (
              <section className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--line)' }}>
                <h2 className="font-semibold">Why {explanation.signalLabel}? (in plain words)</h2>
                {explanation.priceLine && <p className="text-sm">{explanation.priceLine}</p>}
                <p className="text-sm">{scoreSentence(explanation)}</p>
                <p className="text-sm muted">{explanation.zoneLine}</p>
                <p className="text-sm muted">{explanation.confidenceLine}</p>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {explanation.reasons.map((reason, index) => (
                    <li key={index}>{reason}</li>
                  ))}
                </ul>
                <p className="text-sm font-medium">What to do: {explanation.action}</p>
              </section>
            )}
          </div>
        </details>
      )}

      <section className="card space-y-2">
        <h2 className="font-semibold">Price, trend and momentum</h2>
        <TechnicalChart points={technicalPoints} markers={signalMarkers} />
      </section>

      <AccuracyChart rows={accuracyBySignal} title="How this stock's signals did" />

      {keyRow && (
        <KeyNumbersCard row={keyRow} sector={sectorAverages(screenerRows, stock.sector)} range={priceRange} report={latestReport} />
      )}

      {keyRow && (
        <ValueCard
          value={stockValue({
            price: keyRow.price,
            epsTtm: keyRow.epsTtm,
            navPerShare: keyRow.navPerShare,
            dividendYieldPct: keyRow.dividendYieldPct,
            tbillPct: numberOrNull(settings?.tbill_rate_pct),
          })}
        />
      )}

      <section className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-2">
          <h2 className="font-semibold">Economy exposure</h2>
          {!stock.sector || stock.sector === 'Unknown' ? (
            <p className="text-sm muted">Sector not known yet. Run &quot;Sync sectors&quot; in Admin.</p>
          ) : (
            <>
              <p className="text-sm">
                {stock.sector}: <span className="font-semibold">{exposure.label}</span> from economy events in the last 14 days.
              </p>
              {exposure.items.length === 0 && <p className="text-sm muted">No recent economy events affect this sector.</p>}
              <ul className="space-y-1 text-sm">
                {exposure.items.map((item, index) => (
                  <li key={index}>
                    <span className={item.effect > 0 ? 'text-up' : 'text-down'}>{item.effect > 0 ? 'Helps' : 'Hurts'}</span>: {item.event} (
                    {item.eventDate}): {item.why}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="card space-y-2">
          <h2 className="font-semibold">Unusual activity (last {ACTIVITY_DAYS} days)</h2>
          {(activity ?? []).length === 0 && <p className="text-sm muted">Nothing unusual found.</p>}
          <ul className="space-y-2 text-sm">
            {(activity ?? []).map((row: any) => (
              <li key={`${row.trade_date}-${row.signal_type}`}>
                <span className="muted">{row.trade_date}</span> · <span className="font-medium">{row.details?.label ?? row.signal_type.replace(/_/g, ' ')}</span>
                <div>{row.details?.reason}</div>
                {row.risk_level && row.risk_level !== 'low' && <div className="text-xs text-down">Pump-and-dump risk: {row.risk_level}</div>}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {latestResults[0] && <ResultsCard results={latestResults[0]} />}

      <QuarterlyResultsChart quarters={quarters} />

      {quality && <QualityCard report={quality} />}

      <ShareActionsCard
        symbol={stock.symbol}
        stockId={stock.id}
        actions={shareActions}
        heldQuantity={holding ? Number(holding.quantity) : null}
        lastClose={lastClose}
        appliedIds={new Set((appliedRows ?? []).map((row) => Number(row.action_id)))}
        userId={user?.id ?? null}
        today={todaySLT()}
        possibleSplits={unexplainedJumps}
        announced={announcedIssues}
      />

      <DirectorDealingsCard dealings={dealings} summary={dealingSummary} days={DEALINGS_DAYS} />

      <BigHoldersCard ownership={ownership} summary={ownershipSummary} followedKeys={followedKeys} groupLine={groupLine} />

      <HolderHistoryChart history={holdersOverTime} />

      <ConnectionsCard symbol={stock.symbol} name={stock.name} groups={connections} businessSummary={profile?.business_summary ?? null} />

      <section className="card">
        <h2 className="mb-2 font-semibold">Signal history</h2>
        <p className="mb-2 text-xs muted">
          Accuracy for this stock: {scored.length > 0 ? `${hits}/${scored.length} signals right after 5 days (vs the ASPI)` : 'not enough scored signals yet'}
        </p>
        <div className="table-scroll">
          <table className="w-full">
            <thead>
              <tr className="text-xs muted">
                <th className="table-cell">Date</th>
                <th className="table-cell">Signal</th>
                <th className="table-cell">Confidence</th>
                <th className="table-cell">Score</th>
              </tr>
            </thead>
            <tbody>
              {(analyses ?? []).map((row) => (
                <tr key={row.id} className="row-hover">
                  <td className="table-cell">{row.analysis_date}</td>
                  <td className="table-cell">
                    <SignalBadge signal={row.signal} />
                  </td>
                  <td className="table-cell">{row.confidence !== null ? `${Math.round(row.confidence * 100)}%` : '-'}</td>
                  <td className="table-cell">{formatNumber(row.final_score, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">News timeline</h2>
        {(links ?? []).length === 0 && <p className="text-sm muted">No linked news yet.</p>}
        {(links ?? []).map((link: any) => {
          const article = link.news_articles;
          const summary = Array.isArray(article.article_summaries) ? article.article_summaries[0] : article.article_summaries;
          return (
            <NewsItem
              key={article.id}
              title={article.title}
              url={article.url}
              source={article.source}
              publishedAt={article.published_at}
              summary={summary?.summary}
              sentiment={summary?.sentiment}
              impact={summary?.impact}
            />
          );
        })}
      </section>
    </div>
  );
}
