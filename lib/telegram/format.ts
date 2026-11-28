// Plain-text replies for the bot commands (no Markdown: symbols like "_" and "*" would need escaping). Pure.
import { formatNumber, formatPercent, formatRupeesShort } from '@/lib/db/queries';
import { SIGNAL_LABELS } from '@/lib/notify/explain';
import { DigestActivity } from '@/lib/notify/digest';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { PortfolioRisk } from '@/lib/risk/portfolio';
import { ScenarioResult } from '@/lib/risk/scenarios';
import { PerformanceResult } from '@/lib/performance/returns';
import { CommodityTrend, formatPrice, trendWord } from '@/lib/commodities/trend';
import { RuleCheck } from '@/lib/rules/rules';
import { CalendarData } from '@/lib/events/load';
import { PreTradeResult } from '@/lib/risk/pretrade';
import { RESULTS_NOTE, ResultsFigures, resultsText } from '@/lib/fundamentals/results';
import { SizingResult } from '@/lib/risk/sizing';
import { RealReturns } from '@/lib/performance/real';
import { MarketValuation } from '@/lib/market/valuation';
import { DIVIDEND_TAX_PCT, IncomePlan, xdSentence } from '@/lib/events/income';
import { durationText, GoalRate, goalPlan, goalSummaryLine, SavedGoal } from '@/lib/performance/goal';
import { SimulationResult, simulationVerdict } from '@/lib/scoring/simulate';
import { SectorMove } from '@/lib/market/sectors';
import { Idea, IDEAS_NOTE, ideaLine } from '@/lib/ideas/ideas';
import { HORIZONS, KIND_LABELS, StudyRow, studyVerdict } from '@/lib/evidence/studies';
import { allocationSentence, maturitySentence, WealthSummary } from '@/lib/wealth/wealth';
import { DEALINGS_NOTE, dealingSentence, DirectorDealingRow, isMeaningful, summariseByStock, summarySentence } from '@/lib/directors/dealings';
import type { FeedItem, WhaleWithHoldings } from '@/lib/whales/load';
import { changeText } from '@/lib/whales/holdings';
import { WHALES_NOTE } from '@/lib/whales/alerts';
import { QualityReport, qualitySummary, VERDICT_LABELS, ZONE_LABELS } from '@/lib/quality/scores';
import { GROUP_WARNING_PCT, GroupExposure } from '@/lib/groups/groups';

const LIST_LIMIT = 10;
const CLOSE_CALL_POINTS = 0.25;

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function rupees(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}Rs ${formatNumber(Math.abs(value), 0)}`;
}

function times(value: number | null): string {
  return value === null ? '-' : `${formatNumber(value, 1)}x`;
}

function signalText(signal: string | null | undefined): string {
  if (!signal) return 'no signal yet';
  return SIGNAL_LABELS[signal] ?? signal;
}

export interface PortfolioLine {
  symbol: string;
  quantity: number;
  avgCost: number;
  price: number | null;
  changePct: number | null;
  signal: string | null;
}

export function formatPortfolio(lines: PortfolioLine[]): string {
  if (lines.length === 0) return 'No holdings yet. Add them on the Portfolio page of the app.';
  let value = 0;
  let cost = 0;
  const blocks = lines.map((line) => {
    const lineValue = (line.price ?? line.avgCost) * line.quantity;
    const lineCost = line.avgCost * line.quantity;
    value += lineValue;
    cost += lineCost;
    const pnlPct = lineCost > 0 ? ((lineValue - lineCost) / lineCost) * 100 : null;
    return [
      `${shortSymbol(line.symbol)}  Rs ${formatNumber(line.price)} (${formatPercent(line.changePct)} today)`,
      `   ${formatNumber(line.quantity, 0)} shares · ${rupees(lineValue)} · P/L ${formatPercent(pnlPct)} · ${signalText(line.signal)}`,
    ].join('\n');
  });
  const totalPct = cost > 0 ? ((value - cost) / cost) * 100 : null;
  return ['Your portfolio', '', ...blocks, '', `Total ${rupees(value)} · P/L ${rupees(value - cost)} (${formatPercent(totalPct)})`].join('\n');
}

export interface StockAnalysisSummary {
  signal: string | null;
  confidence: number | null;
  analysisDate: string | null;
  action: string | null;
}

export function formatStock(row: ScreenerRow, explanations: string[], analysis: StockAnalysisSummary | null): string {
  const lines = [
    `${row.symbol} · ${row.name}`,
    `${row.sector ?? 'Sector unknown'}`,
    '',
    `Price Rs ${formatNumber(row.price)} (${formatPercent(row.changePct)} today)`,
    `Market cap ${row.marketCap === null ? '-' : `Rs ${formatNumber(row.marketCap / 1e9, 1)} bn`}`,
    `P/E ${times(row.pe)} · P/BV ${times(row.pbv)} · EPS ${formatNumber(row.epsTtm)}`,
    `Dividend yield ${row.dividendYieldPct === null ? '-' : `${formatNumber(row.dividendYieldPct, 1)}%`} · ROE ${row.roePct === null ? '-' : `${formatNumber(row.roePct, 1)}%`}`,
  ];
  if (analysis) {
    const confidence = analysis.confidence === null ? '' : `, confidence ${formatNumber(analysis.confidence, 0)}%`;
    lines.push('', `Signal: ${signalText(analysis.signal)}${confidence} (${analysis.analysisDate})`);
    if (analysis.action) lines.push(analysis.action);
  }
  if (explanations.length > 0) lines.push('', 'What this means:', ...explanations.map((line) => `- ${line}`));
  return lines.join('\n');
}

export function formatRisk(risk: PortfolioRisk): string {
  if (risk.positions.length === 0) return 'No holdings yet, so there is no risk to show.';
  const beta = risk.beta ?? 1;
  const lines = [
    'Portfolio risk',
    '',
    `Value ${rupees(risk.totalValue)} in ${risk.positions.length} holdings`,
    `Acts like ${formatNumber(risk.effectiveStocks, 1)} equal-sized stocks`,
    `If the ASPI falls 10%: about ${rupees(risk.totalValue * beta * -0.1)} (beta ${formatNumber(beta)})`,
    `Time to sell everything: ${risk.daysToSellAll === null ? '-' : `${Math.ceil(risk.daysToSellAll)} trading days`}`,
    '',
    'Biggest positions:',
    ...risk.positions.slice(0, 5).map((position) => `- ${shortSymbol(position.symbol)} ${formatNumber(position.weightPct, 0)}%`),
    'Biggest sectors:',
    ...risk.sectors.slice(0, 3).map((sector) => `- ${sector.sector} ${formatNumber(sector.weightPct, 0)}%`),
  ];
  if (risk.warnings.length > 0) lines.push('', 'Worth a look:', ...risk.warnings.map((warning) => `- ${warning}`));
  else lines.push('', 'No big risk flags.');
  return lines.join('\n');
}

export function formatStressList(results: ScenarioResult[]): string {
  const lines = results.map((result) => `- ${result.scenario.key}: ${result.scenario.label} -> ${rupees(result.totalChangeRs)} (${formatPercent(result.totalMovePct)})`);
  return ['Stress tests on your portfolio (rough estimates)', '', ...lines, '', 'Details for one: /stress rupee (use the name before the colon)'].join('\n');
}

export function formatStressDetail(result: ScenarioResult): string {
  const lines = result.lines.map((line) => {
    const reasons = line.reasons.map((reason) => `${reason.event} ${formatPercent(reason.movePct)}`).join('; ');
    const extra = reasons ? ` (market ${formatPercent(line.marketPart)}; ${reasons})` : '';
    return `- ${shortSymbol(line.symbol)}: ${rupees(line.changeRs)} (${formatPercent(line.movePct)})${extra}`;
  });
  return [
    `${result.scenario.label}`,
    result.scenario.description,
    '',
    `Your portfolio: ${rupees(result.totalChangeRs)} (${formatPercent(result.totalMovePct)})`,
    '',
    ...lines,
    '',
    'Rough estimate: market move x beta, plus sector effects. Not a forecast.',
  ].join('\n');
}

function comparison(yours: number, other: number | null, name: string): string {
  if (other === null) return `${name}: -`;
  const gap = yours - other;
  let verdict = 'about level';
  if (gap >= CLOSE_CALL_POINTS) verdict = `you are ahead by ${formatNumber(gap, 2)} points`;
  if (gap <= -CLOSE_CALL_POINTS) verdict = `you are behind by ${formatNumber(Math.abs(gap), 2)} points`;
  return `${name}: ${formatPercent(other)} (${verdict})`;
}

export function formatPerformance(result: PerformanceResult | null, real: RealReturns | null = null): string {
  if (!result) return 'Tracking has not started. Open the Performance page in the app and press "Start tracking".';
  const realLines: string[] = [];
  if (real?.afterInflationPct != null) realLines.push(`After inflation: ${formatPercent(real.afterInflationPct)} (prices rose ${formatNumber(real.inflationPct ?? 0, 1)}%)`);
  if (real?.usdPct != null) realLines.push(`In US dollars: ${formatPercent(real.usdPct)}`);
  return [
    `Performance since ${result.startDate} (${result.days} days)`,
    '',
    `You: ${formatPercent(result.portfolioPct)}`,
    ...realLines,
    comparison(result.portfolioPct, result.aspiPct, 'ASPI'),
    result.tbillPct === null ? 'T-bill: set the rate on the Performance page' : comparison(result.portfolioPct, result.tbillPct, 'T-bill'),
    '',
    `Put in ${rupees(result.invested)} · taken out ${rupees(result.withdrawn)} · dividends ${rupees(result.dividends)}`,
    `Value now ${rupees(result.currentValue)} · gain ${rupees(result.gainRs)}`,
  ].join('\n');
}

export function formatScreenerList(title: string, rows: ScreenerRow[], describe: (row: ScreenerRow) => string): string {
  if (rows.length === 0) return `${title}\n\nNothing matches right now (or the ratios job has not run yet).`;
  const lines = rows.slice(0, LIST_LIMIT).map((row, index) => `${index + 1}. ${shortSymbol(row.symbol)} · ${describe(row)}`);
  return [title, '', ...lines, '', 'Cheap is not the same as good: check why with /stock SYMBOL.'].join('\n');
}

export interface MarketSummary {
  headline: string | null;
  summary: string | null;
  mood: string | null;
  briefDate: string | null;
  aspi: number | null;
  aspiChangePct: number | null;
  aspiDate: string | null;
}

export function formatMarket(market: MarketSummary): string {
  const lines = [`ASPI ${formatNumber(market.aspi)} (${formatPercent(market.aspiChangePct)}) on ${market.aspiDate ?? '-'}`];
  if (market.headline) lines.push('', `${market.headline} (${market.briefDate})`);
  if (market.mood) lines.push(`Mood: ${market.mood}`);
  if (market.summary) lines.push('', market.summary);
  if (!market.headline) lines.push('', 'No market brief yet today.');
  return lines.join('\n');
}

export function formatWorld(trends: CommodityTrend[]): string {
  const withPrice = trends.filter((trend) => trend.latest !== null);
  if (withPrice.length === 0) return 'No world prices yet.';
  const moving = withPrice.filter((trend) => trend.direction !== 0);
  const lines = withPrice.map(
    (trend) => `- ${trend.commodity.name}: ${formatPrice(trend.latest as number)} ${trend.commodity.unit} · 20 days ${formatPercent(trend.change20dPct)} · ${trendWord(trend)}`,
  );
  const headline = moving.length > 0 ? `${moving.length} moving a lot this month` : 'All steady this month';
  return [`World prices (${headline})`, '', ...lines, '', 'Effects on your stocks: World page in the app.'].join('\n');
}

export function formatActivity(items: DigestActivity[]): string {
  if (items.length === 0) return 'No unusual trading in your stocks over the last 3 days.';
  const lines = items.map((item) => {
    const risk = item.riskLevel && item.riskLevel !== 'low' ? ` · ${item.riskLevel} pump-and-dump risk` : '';
    return `- ${item.symbol}: ${item.label}${risk}${item.reason ? `\n   ${item.reason}` : ''}`;
  });
  return ['Unusual trading in your stocks (last 3 days)', '', ...lines, '', 'Unusual activity is a reason to look, not to buy.'].join('\n');
}

export function formatRules(checks: RuleCheck[]): string {
  if (checks.length === 0) return 'No rules yet. Add them in the app: Risk page -> Your rules.';
  const broken = checks.filter((check) => check.breaches.length > 0);
  const lines = checks.map((check) => `${check.breaches.length === 0 ? 'OK' : 'BROKEN'} - ${check.description}`);
  const details = broken.flatMap((check) => check.breaches.map((breach) => `- ${breach.message}`));
  const headline = broken.length === 0 ? `All ${checks.length} rules kept.` : `${broken.length} of ${checks.length} rules broken.`;
  return ['Your rules', '', headline, '', ...lines, ...(details.length > 0 ? ['', 'Details:', ...details] : [])].join('\n');
}

export function formatCalendar(calendar: CalendarData): string {
  if (calendar.upcoming.length === 0) return 'Nothing announced yet for your held or watched stocks.';
  const lines = calendar.upcoming.slice(0, LIST_LIMIT * 2).map((item) => `- ${item.date}: ${item.text}`);
  const income = calendar.yearlyDividendIncome > 0 ? [`Dividends announced in the last 12 months for the shares you hold: about ${rupees(calendar.yearlyDividendIncome)}`] : [];
  return ['Coming up for your stocks', '', ...lines, '', ...income, 'XD = own the shares before this day to get the dividend.'].join('\n');
}

export function formatPreTrade(stock: ScreenerRow, shares: number, price: number, result: PreTradeResult, signal: string | null): string {
  const warnings = [
    ...result.newlyBrokenRules.map((rule) => `Breaks your rule: ${rule}`),
    ...(result.tradeVsDailyVolumePct !== null && result.tradeVsDailyVolumePct > 20
      ? [`Your order is ${formatNumber(result.tradeVsDailyVolumePct, 0)}% of a normal day's volume: consider buying over several days.`]
      : []),
  ];
  const lines = [
    `Check: buy ${formatNumber(shares, 0)} ${shortSymbol(stock.symbol)} at Rs ${formatNumber(price)}`,
    '',
    `Cost with fees: ${rupees(result.totalCost)} (fees about ${rupees(result.fees)})`,
    `Break-even rise: +${formatNumber(result.breakEvenPct, 2)}%`,
    `Share of your portfolio: ${formatNumber(result.weightBeforePct, 1)}% -> ${formatNumber(result.weightAfterPct, 1)}%`,
    result.sectorAfterPct !== null ? `${stock.sector}: ${formatNumber(result.sectorAfterPct, 0)}% of your portfolio after` : '',
    `Days to sell it all later: ${result.daysToSellAfter === null ? '-' : Math.max(1, Math.ceil(result.daysToSellAfter))}`,
    `P/E ${times(stock.pe)} · P/BV ${times(stock.pbv)} · AI signal: ${signalText(signal)}`,
  ].filter(Boolean);
  if (result.worstScenario) {
    lines.push(`Worst stress test: ${result.worstScenario.label}, about ${formatPercent(result.worstScenario.movePct)} (${rupees(result.worstScenario.lossRs)})`);
  }
  if (warnings.length > 0) lines.push('', 'Watch out:', ...warnings.map((warning) => `- ${warning}`));
  return lines.join('\n');
}

export function formatSizing(symbol: string, price: number, stopPrice: number, riskPct: number, result: SizingResult): string {
  const title = `Position size: ${shortSymbol(symbol)} at Rs ${formatNumber(price)}, stop Rs ${formatNumber(stopPrice)}`;
  if (!result.ok) return `${title}\n\n${result.reason}`;
  const size = result.size;
  const limit =
    size.limitedBy === 'weight'
      ? `Limited by your stock weight limit (risk alone would allow ${formatNumber(size.sharesByRisk, 0)}).`
      : `Risk budget ${rupees(size.riskBudgetRs)} (${formatNumber(riskPct, 1)}% of your portfolio) / ${rupees(size.lossPerShare)} lost per share at the stop.`;
  return [
    title,
    '',
    `Buy at most ${formatNumber(size.suggestedShares, 0)} shares (about ${rupees(size.cost)} with fees).`,
    `If it falls to your stop you lose about ${rupees(size.lossIfStopped)}.`,
    limit,
    '',
    `Then: /check ${shortSymbol(symbol)} ${size.suggestedShares} for the full pre-trade check.`,
  ].join('\n');
}

export function formatGoal(goal: SavedGoal | null, startRs: number, rates: GoalRate[]): string {
  if (!goal) return 'No goal set yet. Set one in the app: Performance page -> Wealth goal.';
  const title = `Goal ${rupees(goal.goalRs)} in ${goal.years} years, adding ${rupees(goal.monthlyRs)} a month (from ${rupees(startRs)} now)`;
  if (rates.length === 0) return `${title}\n\nAdd an expected return or the T-bill rate in the app to see when you get there.`;
  const rows = goalPlan({ startRs, monthlyRs: goal.monthlyRs, goalRs: goal.goalRs, years: goal.years, rates }).map(
    (row) => `- ${row.label} (${formatNumber(row.yearlyPct, 1)}%): ${rupees(row.valueAtEnd)} after ${goal.years} years; goal in ${durationText(row.monthsToGoal)}`,
  );
  const summary = goalSummaryLine(goal, startRs, rates);
  return [title, '', ...(summary ? [summary, ''] : []), ...rows, '', 'Before tax and inflation.'].join('\n');
}

export function formatAiTest(result: SimulationResult | null): string {
  if (!result || result.points.length < 2) return 'Not enough signal history yet. This fills in as the analysis runs each evening.';
  const days = result.points.length - 1;
  return [
    `Following the AI signals (paper portfolio, ${days} trading days)`,
    '',
    `AI picks: ${formatPercent(result.aiPct)} (fees cost ${formatNumber(result.feesPct, 1)} points)`,
    `ASPI: ${formatPercent(result.aspiPct)}`,
    `Every analysed stock: ${formatPercent(result.allPct)}`,
    '',
    simulationVerdict(result),
    '',
    'Each day: equal amounts of every stock rated BUY the evening before, cash when none. Past results do not promise future ones.',
  ].join('\n');
}

export function formatSectors(moves: SectorMove[], asOf: string | null): string {
  if (moves.length === 0) return 'No sector figures yet: they need a few weeks of prices.';
  const lines = moves.map((move) => {
    const yours = move.isYours ? ' (yours)' : '';
    return `- ${move.sector}${yours}: week ${formatPercent(move.changes.week)}, month ${formatPercent(move.changes.month)}, 3 months ${formatPercent(move.changes.quarter)}`;
  });
  return [`Sector moves to ${asOf ?? '?'} (typical stock in each sector, best month first)`, '', ...lines].join('\n');
}

export function formatWealth(wealth: WealthSummary): string {
  const lines = [`Net worth: ${rupees(wealth.netWorth)}`, ''];
  for (const group of wealth.groups) lines.push(`- ${group.label}: ${rupees(group.value)} (${formatNumber(group.sharePct, 0)}%)`);
  const allocation = allocationSentence(wealth);
  if (allocation) lines.push('', allocation);
  if (wealth.maturingSoon.length > 0) lines.push('', 'Maturing in the next 30 days:', ...wealth.maturingSoon.map((asset) => `- ${maturitySentence(asset)}`));
  if (wealth.assets.length === 0) lines.push('', 'Add your FDs, T-bills and savings in the app (Wealth page) to see your whole picture.');
  return lines.join('\n');
}

export function formatValuation(valuation: MarketValuation): string {
  return [`Is the market cheap?${valuation.date ? ` (${valuation.date})` : ''}`, '', ...valuation.sentences.map((sentence) => `- ${sentence}`)].join('\n');
}

export function formatIncome(plan: IncomePlan): string {
  const months = plan.months
    .filter((month) => month.announcedRs + month.expectedRs > 0)
    .map((month) => `- ${month.month}: ${rupees(month.announcedRs + month.expectedRs)}${month.announcedRs > 0 ? ' (declared)' : ''}`);
  const stocks = plan.stocks
    .filter((stock) => stock.lastYearPerShare > 0)
    .map((stock) => `- ${shortSymbol(stock.symbol)}: ${stock.yieldOnCostPct === null ? '-' : formatNumber(stock.yieldOnCostPct, 1) + '%'} on what you paid, pays ${stock.steadiness} (${stock.yearsPaid}/${stock.yearsChecked} years)`);
  const xd = xdSentence(plan.xdDrop);
  return [
    `Dividend income, next 12 months: about ${rupees(plan.nextYearRs)} (${rupees(plan.nextYearAfterTaxRs)} after ${DIVIDEND_TAX_PCT}% tax)`,
    '',
    ...(months.length > 0 ? months : ['- nothing declared or expected yet']),
    ...(stocks.length > 0 ? ['', ...stocks] : []),
    ...(xd ? ['', xd] : []),
    '',
    'Expected = last year repeated; never guaranteed.',
  ].join('\n');
}

export function formatIdeas(ideas: Idea[]): string {
  if (ideas.length === 0) return 'No stock has enough good signs lined up right now.';
  return ['Ideas worth researching', '', ...ideas.map((idea) => `- ${ideaLine(idea)}`), '', IDEAS_NOTE].join('\n');
}

export function formatEvidence(studies: StudyRow[]): string {
  const longest = HORIZONS[HORIZONS.length - 1];
  const rows = studies.filter((row) => row.horizonDays === longest.days).sort((a, b) => (b.medianExcessPct ?? -99) - (a.medianExcessPct ?? -99));
  if (rows.length === 0) return 'No evidence yet: the evidence job runs on Saturdays.';
  const lines = rows.map(
    (row) =>
      `- ${KIND_LABELS[row.kind]}: ${formatPercent(row.medianExcessPct)} vs ASPI over ${longest.label}, beat it ${row.beatMarketPct === null ? '-' : formatNumber(row.beatMarketPct, 0) + '%'} of ${row.cases} cases. ${studyVerdict(row)}.`,
  );
  return [`What happened next on the CSE (typical case, ${longest.label})`, '', ...lines].join('\n');
}

// /results: newest quarterly report of each held or watched stock, newest period first.
export function formatResults(results: ResultsFigures[]): string {
  if (results.length === 0) return 'No quarterly reports read yet for your stocks. The fundamentals job reads them after the close.';
  const sorted = [...results].sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? ''));
  return ['Latest results for your stocks', ...sorted.slice(0, LIST_LIMIT).map(resultsText), RESULTS_NOTE].join('\n\n');
}

// /directors: every dealing in your stocks, then the market's biggest net buying and selling.
export function formatDirectorDealings(dealings: DirectorDealingRow[], trackedIds: Set<number>, days: number): string {
  const yours = dealings.filter((row) => trackedIds.has(row.stockId)).slice(0, LIST_LIMIT).map((row) => `- ${dealingSentence(row)}`);
  const summaries = summariseByStock(dealings.filter((row) => !trackedIds.has(row.stockId))).filter(isMeaningful);
  const buying = summaries.filter((summary) => summary.lean === 'buying').slice(0, LIST_LIMIT / 2).map((summary) => `- ${summarySentence(summary)}`);
  const selling = summaries.filter((summary) => summary.lean === 'selling').slice(0, LIST_LIMIT / 2).map((summary) => `- ${summarySentence(summary)}`);
  const lines = [`Director dealings, last ${days} days`, ''];
  lines.push('Your stocks:', ...(yours.length > 0 ? yours : ['- none reported']), '');
  if (buying.length > 0) lines.push('Biggest director buying elsewhere:', ...buying, '');
  if (selling.length > 0) lines.push('Biggest director selling elsewhere:', ...selling, '');
  lines.push(DEALINGS_NOTE);
  return lines.join('\n');
}

const WHALE_HOLDINGS_SHOWN = 5;
const WHALE_MOVES_SHOWN = 8;

function whaleHoldingLine(holding: WhaleWithHoldings['holdings'][number]): string {
  const pct = holding.pct === null ? '' : ` ${formatNumber(holding.pct, 2)}%`;
  const change = changeText(holding);
  const changePart = change ? `, ${change} vs the list before` : '';
  const value = holding.valueRs === null ? '' : `, ${formatRupeesShort(holding.valueRs)}`;
  const gone = holding.inLatestList ? '' : ` (not in the ${holding.latestListDate} top 20)`;
  return `- ${holding.symbol.split('.')[0]}${pct} (list of ${holding.asOf}${changePart}${value})${gone}`;
}

function whaleHeadline(whale: WhaleWithHoldings): string {
  const current = whale.holdings.filter((holding) => holding.inLatestList).length;
  return `${whale.name}: ${current} stock(s) in the latest top-20 lists, about ${formatRupeesShort(whale.totalValueRs)} at today's prices`;
}

function feedLine(item: FeedItem): string {
  return `- ${item.date} ${item.whaleName} · ${item.symbol.split('.')[0]}: ${item.text}`;
}

// /whales: everyone you follow, their biggest current holdings, and the newest moves.
export function formatWhales(whales: WhaleWithHoldings[], feed: FeedItem[]): string {
  if (whales.length === 0) return 'You are not following any investors yet. Add them (with the ways filings write their name) on the Whales page.';
  const lines = ['Investors you follow', ''];
  for (const whale of whales) {
    lines.push(whaleHeadline(whale));
    const current = whale.holdings.filter((holding) => holding.inLatestList).slice(0, WHALE_HOLDINGS_SHOWN);
    lines.push(...(current.length > 0 ? current.map(whaleHoldingLine) : ['- not in any top-20 list on file']), '');
  }
  if (feed.length > 0) lines.push('Latest moves:', ...feed.slice(0, WHALE_MOVES_SHOWN).map(feedLine), '');
  lines.push(WHALES_NOTE);
  return lines.join('\n');
}

// /whale NAME: one investor, every holding on file and their own moves.
export function formatWhale(whale: WhaleWithHoldings | null, feed: FeedItem[], query: string): string {
  if (!whale) return `You are not following anyone matching "${query}". /whales lists who you follow.`;
  const lines = [whaleHeadline(whale), ''];
  lines.push(...(whale.holdings.length > 0 ? whale.holdings.map(whaleHoldingLine) : ['- not in any top-20 list on file']), '');
  const own = feed.filter((item) => item.whaleId === whale.id).slice(0, LIST_LIMIT);
  if (own.length > 0) lines.push('Moves:', ...own.map(feedLine), '');
  lines.push(WHALES_NOTE);
  return lines.join('\n');
}

const QUALITY_NOTE = 'From the latest report on file. Describes the business, not where the share price goes next.';

// /quality SYMBOL: the scores, every red flag, and which F-score checks failed.
export function formatQuality(symbol: string, report: QualityReport): string {
  const lines = [`Quality and red flags: ${symbol}`, report.periodEnd ? `Report for the period to ${report.periodEnd}` : 'No report read yet', ''];
  const score = report.piotroski;
  if (score && score.known > 0) {
    lines.push(`F-score: ${score.passed}/${score.known} (${VERDICT_LABELS[score.verdict]})`);
    const failed = score.tests.filter((test) => test.passed === false).map((test) => `  ✗ ${test.label}${test.detail ? ` (${test.detail})` : ''}`);
    lines.push(...failed);
  }
  if (report.altman) lines.push(`Altman Z: ${report.altman.z.toFixed(2)} (${ZONE_LABELS[report.altman.zone]})`);
  else if (report.altmanNote) lines.push(`Altman Z: ${report.altmanNote}`);
  lines.push('');
  if (report.flags.length === 0) lines.push('No red flags in the figures on file.');
  for (const flag of report.flags) lines.push(`${flag.severity === 'warn' ? '⚠️' : '-'} ${flag.text}`);
  lines.push('', QUALITY_NOTE);
  return lines.join('\n');
}

// /quality with no symbol: one line per stock you hold, red flags first.
export function formatQualityList(items: { symbol: string; report: QualityReport }[]): string {
  if (items.length === 0) return 'You have no holdings yet. Try /quality JKH for one stock.';
  const withWarnings = (item: { report: QualityReport }) => item.report.flags.some((flag) => flag.severity === 'warn') || item.report.altman?.zone === 'distress';
  const sorted = [...items].sort((a, b) => Number(withWarnings(b)) - Number(withWarnings(a)));
  const lines = sorted.map((item) => `- ${qualitySummary(item.symbol, item.report) ?? `${item.symbol}: no report figures yet`}`);
  return ['Quality of the stocks you hold', ...lines.slice(0, LIST_LIMIT * 2), '', 'Details: /quality SYMBOL', QUALITY_NOTE].join('\n');
}

const GROUPS_NOTE = 'A group = listed companies where one holds 20% or more of another (top-20 shareholder lists). They tend to move together.';

// /groups: your holdings by business group.
export function formatGroups(exposures: GroupExposure[], holdingCount: number): string {
  if (holdingCount === 0) return 'You have no holdings yet.';
  if (exposures.length === 0) return ['None of your stocks belong to the same business group.', '', GROUPS_NOTE].join('\n');
  const lines = exposures.map((exposure) => {
    const mark = exposure.weightPct >= GROUP_WARNING_PCT ? '⚠️ ' : '- ';
    return `${mark}${exposure.groupName} group: ${formatNumber(exposure.weightPct, 1)}% (${formatRupeesShort(exposure.valueRs)}) in ${exposure.symbols.join(', ')}`;
  });
  return ['Your money by business group', ...lines, '', GROUPS_NOTE].join('\n');
}
