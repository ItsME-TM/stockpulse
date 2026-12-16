// Replies for the bot commands, in one layout (lib/telegram/layout): an emoji title in bold, key figures with bold
// labels, one thing per list item with its details on indented lines, ▲ ▼ for moves and small print last. Pure.
import { formatNumber, formatPercent, formatRupeesShort } from '@/lib/db/queries';
import { SIGNAL_LABELS } from '@/lib/notify/explain';
import { DigestActivity } from '@/lib/notify/digest';
import { ScreenerRow } from '@/lib/fundamentals/screener';
import { PortfolioRisk } from '@/lib/risk/portfolio';
import { ScenarioResult } from '@/lib/risk/scenarios';
import { PerformanceResult } from '@/lib/performance/returns';
import { CommodityTrend, formatPrice, trendWindowLabel, trendWord } from '@/lib/commodities/trend';
import { RuleCheck } from '@/lib/rules/rules';
import { CalendarData } from '@/lib/events/load';
import { PreTradeResult } from '@/lib/risk/pretrade';
import { RESULTS_NOTE, ResultsFigures, resultsSummary } from '@/lib/fundamentals/results';
import { SizingResult } from '@/lib/risk/sizing';
import { RealReturns } from '@/lib/performance/real';
import { MarketValuation } from '@/lib/market/valuation';
import { DIVIDEND_TAX_PCT, IncomePlan, xdSentence } from '@/lib/events/income';
import { durationText, GoalRate, goalPlan, goalSummaryLine, SavedGoal } from '@/lib/performance/goal';
import { SimulationResult, simulationVerdict } from '@/lib/scoring/simulate';
import { PERIODS, SectorMove } from '@/lib/market/sectors';
import { Idea, IDEAS_NOTE } from '@/lib/ideas/ideas';
import { HORIZONS, KIND_LABELS, StudyRow, studyVerdict } from '@/lib/evidence/studies';
import { allocationSentence, maturitySentence, WealthSummary } from '@/lib/wealth/wealth';
import { DEALINGS_NOTE, dealingSentence, DirectorDealingRow, isMeaningful, summariseByStock, summarySentence } from '@/lib/directors/dealings';
import type { FeedItem, WhaleWithHoldings } from '@/lib/whales/load';
import { changeText } from '@/lib/whales/holdings';
import { WHALES_NOTE } from '@/lib/whales/alerts';
import { QualityReport, qualitySummary, VERDICT_LABELS, ZONE_LABELS } from '@/lib/quality/scores';
import { GROUP_WARNING_PCT, GroupExposure } from '@/lib/groups/groups';
import { blocks, bold, bullet, field, INDENT, item, move, NO_VALUE, note, section, title } from './layout';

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
  return value === null ? NO_VALUE : `${formatNumber(value, 1)}x`;
}

function pctOrDash(value: number | null, digits: number): string {
  return value === null ? NO_VALUE : `${formatNumber(value, digits)}%`;
}

function signalText(signal: string | null | undefined): string {
  if (!signal) return 'no signal yet';
  return SIGNAL_LABELS[signal] ?? signal;
}

// Splits "JKH: some words" into the name and the rest, so the name can be bold.
function splitName(sentence: string): [string, string] {
  const colon = sentence.indexOf(': ');
  if (colon <= 0 || colon > 40) return ['', sentence];
  return [sentence.slice(0, colon), sentence.slice(colon + 2)];
}

function namedLine(sentence: string): string {
  const [name, rest] = splitName(sentence);
  return name ? bullet(`${bold(name)}: ${rest}`) : bullet(rest);
}

function titled(label: string, lines: string[]): string {
  return [section(label), ...lines].join('\n');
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
  const items = lines.map((line) => {
    const lineValue = (line.price ?? line.avgCost) * line.quantity;
    const lineCost = line.avgCost * line.quantity;
    value += lineValue;
    cost += lineCost;
    const pnlPct = lineCost > 0 ? ((lineValue - lineCost) / lineCost) * 100 : null;
    return item(
      shortSymbol(line.symbol),
      `Rs ${formatNumber(line.price)} · ${move(line.changePct)} today`,
      `${formatNumber(line.quantity, 0)} shares · ${rupees(lineValue)}`,
      `P/L ${move(pnlPct)} · ${signalText(line.signal)}`,
    );
  });
  const totalPct = cost > 0 ? ((value - cost) / cost) * 100 : null;
  return blocks(
    title('💼', 'Your portfolio'),
    [field('Total', rupees(value)), field('P/L', `${rupees(value - cost)} (${move(totalPct)})`)].join('\n'),
    items.join('\n'),
  );
}

export interface StockAnalysisSummary {
  signal: string | null;
  confidence: number | null;
  analysisDate: string | null;
  action: string | null;
}

export function formatStock(row: ScreenerRow, explanations: string[], analysis: StockAnalysisSummary | null): string {
  const figures = [
    field('Price', `Rs ${formatNumber(row.price)} (${move(row.changePct)} today)`),
    field('Market cap', row.marketCap === null ? NO_VALUE : `Rs ${formatNumber(row.marketCap / 1e9, 1)} bn`),
    `${field('P/E', times(row.pe))} · ${field('P/BV', times(row.pbv))} · ${field('EPS', formatNumber(row.epsTtm))}`,
    `${field('Dividend yield', pctOrDash(row.dividendYieldPct, 1))} · ${field('ROE', pctOrDash(row.roePct, 1))}`,
  ];
  let signal: string | null = null;
  if (analysis) {
    const confidence = analysis.confidence === null ? '' : `, confidence ${formatNumber(analysis.confidence, 0)}%`;
    signal = [`${field('Signal', `${signalText(analysis.signal)}${confidence}`)} (${analysis.analysisDate})`, analysis.action].filter(Boolean).join('\n');
  }
  return blocks(
    title('📈', `${shortSymbol(row.symbol)} · ${row.name}`, row.sector ?? 'Sector unknown'),
    figures.join('\n'),
    signal,
    explanations.length > 0 ? titled('What this means', explanations.map(bullet)) : null,
  );
}

export function formatRisk(risk: PortfolioRisk): string {
  if (risk.positions.length === 0) return 'No holdings yet, so there is no risk to show.';
  const beta = risk.beta ?? 1;
  const figures = [
    field('Acts like', `${formatNumber(risk.effectiveStocks, 1)} equal-sized stocks`),
    field('If the ASPI falls 10%', `about ${rupees(risk.totalValue * beta * -0.1)} (beta ${formatNumber(beta)})`),
    field('Time to sell everything', risk.daysToSellAll === null ? NO_VALUE : `${Math.ceil(risk.daysToSellAll)} trading days`),
  ];
  const biggest = [
    titled('Biggest positions', risk.positions.slice(0, 5).map((position) => bullet(`${shortSymbol(position.symbol)} ${formatNumber(position.weightPct, 0)}%`))),
    titled('Biggest sectors', risk.sectors.slice(0, 3).map((sector) => bullet(`${sector.sector} ${formatNumber(sector.weightPct, 0)}%`))),
  ];
  const warnings = risk.warnings.length > 0 ? [`⚠️ ${bold('Worth a look')}`, ...risk.warnings.map(bullet)].join('\n') : '✅ No big risk flags.';
  return blocks(title('🛡️', 'Portfolio risk', `${rupees(risk.totalValue)} in ${risk.positions.length} holdings`), figures.join('\n'), biggest.join('\n'), warnings);
}

export function formatStressList(results: ScenarioResult[]): string {
  const items = results.map((result) =>
    item(result.scenario.label, `Your portfolio: ${rupees(result.totalChangeRs)} (${move(result.totalMovePct)})`, `Details: /stress ${result.scenario.key}`),
  );
  return blocks(title('🧪', 'Stress tests on your portfolio', 'Rough estimates'), items.join('\n'));
}

export function formatStressDetail(result: ScenarioResult): string {
  const items = result.lines.map((line) => {
    const reasons = line.reasons.map((reason) => `${reason.event} ${move(reason.movePct)}`).join('; ');
    return item(shortSymbol(line.symbol), `${rupees(line.changeRs)} (${move(line.movePct)})`, reasons ? `market ${move(line.marketPart)}; ${reasons}` : null);
  });
  return blocks(
    title('🧪', result.scenario.label, result.scenario.description),
    field('Your portfolio', `${rupees(result.totalChangeRs)} (${move(result.totalMovePct)})`),
    items.join('\n'),
    note('Rough estimate: market move x beta, plus sector effects. Not a forecast.'),
  );
}

function comparison(yours: number, other: number | null, name: string): string {
  if (other === null) return field(name, NO_VALUE);
  const gap = yours - other;
  let verdict = 'about level';
  if (gap >= CLOSE_CALL_POINTS) verdict = `you are ahead by ${formatNumber(gap, 2)} points`;
  if (gap <= -CLOSE_CALL_POINTS) verdict = `you are behind by ${formatNumber(Math.abs(gap), 2)} points`;
  return `${field(name, move(other))} (${verdict})`;
}

export function formatPerformance(result: PerformanceResult | null, real: RealReturns | null = null): string {
  if (!result) return 'Tracking has not started. Open the Performance page in the app and press "Start tracking".';
  const returns = [field('You', move(result.portfolioPct))];
  if (real?.afterInflationPct != null) returns.push(`${field('After inflation', move(real.afterInflationPct))} (prices rose ${formatNumber(real.inflationPct ?? 0, 1)}%)`);
  if (real?.usdPct != null) returns.push(field('In US dollars', move(real.usdPct)));
  returns.push(comparison(result.portfolioPct, result.aspiPct, 'ASPI'));
  returns.push(result.tbillPct === null ? field('T-bill', 'set the rate on the Performance page') : comparison(result.portfolioPct, result.tbillPct, 'T-bill'));
  const money = [
    field('Put in', rupees(result.invested)),
    field('Taken out', rupees(result.withdrawn)),
    field('Dividends', rupees(result.dividends)),
    field('Value now', rupees(result.currentValue)),
    field('Gain', rupees(result.gainRs)),
  ];
  return blocks(title('📊', 'Your performance', `Since ${result.startDate} (${result.days} days)`), returns.join('\n'), money.join('\n'));
}

export function formatScreenerList(heading: string, rows: ScreenerRow[], describe: (row: ScreenerRow) => string): string {
  if (rows.length === 0) return blocks(title('🔎', heading), 'Nothing matches right now (or the ratios job has not run yet).');
  const lines = rows.slice(0, LIST_LIMIT).map((row, index) => `${index + 1}. ${bold(shortSymbol(row.symbol))}\n${INDENT}${describe(row)}`);
  return blocks(title('🔎', heading), lines.join('\n'), note('Cheap is not the same as good: check why with /stock SYMBOL.'));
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
  const aspi = `${field('ASPI', `${formatNumber(market.aspi)} (${move(market.aspiChangePct)})`)} on ${market.aspiDate ?? NO_VALUE}`;
  const about = [market.briefDate, market.mood ? `Mood: ${market.mood}` : null].filter(Boolean).join(' · ');
  const brief = market.headline ? [bold(market.headline), about].filter(Boolean).join('\n') : 'No market brief yet today.';
  return blocks(title('🏛️', 'Market today'), aspi, brief, market.summary);
}

export function formatWorld(trends: CommodityTrend[]): string {
  const withPrice = trends.filter((trend) => trend.latest !== null);
  if (withPrice.length === 0) return 'No world prices yet.';
  const moving = withPrice.filter((trend) => trend.direction !== 0);
  const items = withPrice.map((trend) =>
    item(trend.commodity.name, `${formatPrice(trend.latest as number)} ${trend.commodity.unit}`, `${trendWindowLabel(trend.commodity)} ${move(trend.change20dPct)} · ${trendWord(trend)}`),
  );
  const headline = moving.length > 0 ? `${moving.length} moving a lot this month` : 'All steady this month';
  return blocks(title('🌍', 'World prices', headline), items.join('\n'), note('Effects on your stocks: World page in the app.'));
}

export function formatActivity(items: DigestActivity[]): string {
  if (items.length === 0) return 'No unusual trading in your stocks over the last 3 days.';
  const lines = items.map((entry) =>
    item(entry.symbol, entry.label, entry.riskLevel && entry.riskLevel !== 'low' ? `⚠️ ${entry.riskLevel} pump-and-dump risk` : null, entry.reason),
  );
  return blocks(title('👀', 'Unusual trading in your stocks', 'Last 3 days'), lines.join('\n'), note('Unusual activity is a reason to look, not to buy.'));
}

export function formatRules(checks: RuleCheck[]): string {
  if (checks.length === 0) return 'No rules yet. Add them in the app: Risk page -> Your rules.';
  const broken = checks.filter((check) => check.breaches.length > 0);
  const lines = checks.map((check) => `${check.breaches.length === 0 ? '✅' : '❌'} ${check.description}`);
  const details = broken.flatMap((check) => check.breaches.map((breach) => bullet(breach.message)));
  const headline = broken.length === 0 ? `All ${checks.length} rules kept.` : `${broken.length} of ${checks.length} rules broken.`;
  return blocks(title('📏', 'Your rules', headline), lines.join('\n'), details.length > 0 ? titled('Details', details) : null);
}

export function formatCalendar(calendar: CalendarData): string {
  if (calendar.upcoming.length === 0) return 'Nothing announced yet for your held or watched stocks.';
  // One heading per date, with that day's events under it.
  const byDate = new Map<string, string[]>();
  for (const entry of calendar.upcoming.slice(0, LIST_LIMIT * 2)) byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry.text]);
  const days = Array.from(byDate, ([date, texts]) => item(date, ...texts));
  const income =
    calendar.yearlyDividendIncome > 0 ? `Dividends announced in the last 12 months for the shares you hold: about ${bold(rupees(calendar.yearlyDividendIncome))}` : null;
  return blocks(title('📅', 'Coming up for your stocks'), days.join('\n'), income, note('XD = own the shares before this day to get the dividend.'));
}

export function formatPreTrade(stock: ScreenerRow, shares: number, price: number, result: PreTradeResult, signal: string | null): string {
  const warnings = [
    ...result.newlyBrokenRules.map((rule) => `Breaks your rule: ${rule}`),
    ...(result.tradeVsDailyVolumePct !== null && result.tradeVsDailyVolumePct > 20
      ? [`Your order is ${formatNumber(result.tradeVsDailyVolumePct, 0)}% of a normal day's volume: consider buying over several days.`]
      : []),
  ];
  const lines = [
    field('Cost with fees', `${rupees(result.totalCost)} (fees about ${rupees(result.fees)})`),
    field('Break-even rise', `+${formatNumber(result.breakEvenPct, 2)}%`),
    field('Share of your portfolio', `${formatNumber(result.weightBeforePct, 1)}% → ${formatNumber(result.weightAfterPct, 1)}%`),
    result.sectorAfterPct !== null ? field(stock.sector ?? 'Sector', `${formatNumber(result.sectorAfterPct, 0)}% of your portfolio after`) : '',
    field('Days to sell it all later', result.daysToSellAfter === null ? NO_VALUE : String(Math.max(1, Math.ceil(result.daysToSellAfter)))),
    `${field('P/E', times(stock.pe))} · ${field('P/BV', times(stock.pbv))}`,
    field('AI signal', signalText(signal)),
  ].filter(Boolean);
  if (result.worstScenario) {
    lines.push(field('Worst stress test', `${result.worstScenario.label}, about ${formatPercent(result.worstScenario.movePct)} (${rupees(result.worstScenario.lossRs)})`));
  }
  return blocks(
    title('🧾', `Check: buy ${formatNumber(shares, 0)} ${shortSymbol(stock.symbol)}`, `At Rs ${formatNumber(price)}`),
    lines.join('\n'),
    warnings.length > 0 ? [`⚠️ ${bold('Watch out')}`, ...warnings.map(bullet)].join('\n') : '✅ No rules broken by this buy.',
  );
}

export function formatSizing(symbol: string, price: number, stopPrice: number, riskPct: number, result: SizingResult): string {
  const heading = title('📐', `Position size: ${shortSymbol(symbol)}`, `Price Rs ${formatNumber(price)} · stop Rs ${formatNumber(stopPrice)}`);
  if (!result.ok) return blocks(heading, result.reason);
  const size = result.size;
  const limit =
    size.limitedBy === 'weight'
      ? `Limited by your stock weight limit (risk alone would allow ${formatNumber(size.sharesByRisk, 0)}).`
      : `Risk budget ${rupees(size.riskBudgetRs)} (${formatNumber(riskPct, 1)}% of your portfolio) / ${rupees(size.lossPerShare)} lost per share at the stop.`;
  return blocks(
    heading,
    [
      `Buy at most ${bold(`${formatNumber(size.suggestedShares, 0)} shares`)} (about ${rupees(size.cost)} with fees).`,
      `If it falls to your stop you lose about ${bold(rupees(size.lossIfStopped))}.`,
      limit,
    ].join('\n'),
    `Then: /check ${shortSymbol(symbol)} ${size.suggestedShares} for the full pre-trade check.`,
  );
}

export function formatGoal(goal: SavedGoal | null, startRs: number, rates: GoalRate[]): string {
  if (!goal) return 'No goal set yet. Set one in the app: Performance page -> Wealth goal.';
  const heading = title('🎯', `Goal: ${rupees(goal.goalRs)} in ${goal.years} years`, `Adding ${rupees(goal.monthlyRs)} a month, from ${rupees(startRs)} now`);
  if (rates.length === 0) return blocks(heading, 'Add an expected return or the T-bill rate in the app to see when you get there.');
  const rows = goalPlan({ startRs, monthlyRs: goal.monthlyRs, goalRs: goal.goalRs, years: goal.years, rates }).map((row) =>
    item(`${row.label} (${formatNumber(row.yearlyPct, 1)}%)`, `${rupees(row.valueAtEnd)} after ${goal.years} years`, `Goal in ${durationText(row.monthsToGoal)}`),
  );
  return blocks(heading, goalSummaryLine(goal, startRs, rates), rows.join('\n'), note('Before tax and inflation.'));
}

export function formatAiTest(result: SimulationResult | null): string {
  if (!result || result.points.length < 2) return 'Not enough signal history yet. This fills in as the analysis runs each evening.';
  const days = result.points.length - 1;
  return blocks(
    title('🤖', 'Following the AI signals', `Paper portfolio, ${days} trading days`),
    [
      `${field('AI picks', move(result.aiPct))} (fees cost ${formatNumber(result.feesPct, 1)} points)`,
      field('ASPI', move(result.aspiPct)),
      field('Every analysed stock', move(result.allPct)),
    ].join('\n'),
    simulationVerdict(result),
    note('Each day: equal amounts of every stock rated BUY the evening before, cash when none. Past results do not promise future ones.'),
  );
}

const PERIOD_SHORT: Record<string, string> = { week: '1W', month: '1M', quarter: '3M' };

// /sectors. tradingDays = trading days on file in the window looked back over, to explain a missing figure.
export function formatSectors(moves: SectorMove[], asOf: string | null, tradingDays: number | null = null): string {
  if (moves.length === 0) return 'No sector figures yet: they need a few weeks of prices.';
  const items = moves.map((sector) => {
    const changes = PERIODS.map((period) => `${PERIOD_SHORT[period.key]} ${move(sector.changes[period.key])}`).join('   ');
    return `${sector.isYours ? '⭐' : '▸'} ${bold(sector.sector)}\n${INDENT}${changes}`;
  });
  const order = moves.some((sector) => sector.changes.month !== null) ? 'Best month first.' : 'Best week first.';
  const legend = `1W = 1 week, 1M = 1 month, 3M = 3 months. ${order}${moves.some((sector) => sector.isYours) ? ' ⭐ = you hold shares in it.' : ''}`;
  return blocks(title('🧭', 'Sector moves', `To ${asOf ?? '?'} · typical stock in each sector`), legend, items.join('\n'), sectorGaps(moves, tradingDays));
}

// Why a figure is "—": not enough days of prices yet, or too few stocks in that sector priced on both days.
function sectorGaps(moves: SectorMove[], tradingDays: number | null): string | null {
  const missing = PERIODS.filter((period) => moves.some((sector) => sector.changes[period.key] === null));
  if (missing.length === 0) return null;
  const tooShort = tradingDays === null ? [] : missing.filter((period) => tradingDays <= period.tradingDays);
  if (tooShort.length > 0) {
    const needs = tooShort.map((period) => `${period.label} needs ${period.tradingDays + 1}`).join(' and ');
    return note(`— = not enough price history yet: ${needs} trading days of prices, and only ${tradingDays} are on file.`);
  }
  return note('— = fewer than 2 stocks in that sector have prices from back then. Admin → Price history, all stocks loads them.');
}

export function formatWealth(wealth: WealthSummary): string {
  const groups = wealth.groups.map((group) => bullet(`${group.label}: ${rupees(group.value)} (${formatNumber(group.sharePct, 0)}%)`));
  return blocks(
    title('🏦', `Net worth: ${rupees(wealth.netWorth)}`),
    groups.join('\n'),
    allocationSentence(wealth),
    wealth.maturingSoon.length > 0 ? titled('Maturing in the next 30 days', wealth.maturingSoon.map((asset) => bullet(maturitySentence(asset)))) : null,
    wealth.assets.length === 0 ? 'Add your FDs, T-bills and savings in the app (Wealth page) to see your whole picture.' : null,
  );
}

export function formatValuation(valuation: MarketValuation): string {
  return blocks(title('⚖️', 'Is the market cheap?', valuation.date), valuation.sentences.map(bullet).join('\n'));
}

export function formatIncome(plan: IncomePlan): string {
  const months = plan.months
    .filter((month) => month.announcedRs + month.expectedRs > 0)
    .map((month) => bullet(`${month.month}: ${rupees(month.announcedRs + month.expectedRs)}${month.announcedRs > 0 ? ' (declared)' : ''}`));
  const stocks = plan.stocks
    .filter((stock) => stock.lastYearPerShare > 0)
    .map((stock) =>
      item(
        shortSymbol(stock.symbol),
        `${stock.yieldOnCostPct === null ? NO_VALUE : formatNumber(stock.yieldOnCostPct, 1) + '%'} on what you paid`,
        `Pays ${stock.steadiness} (${stock.yearsPaid}/${stock.yearsChecked} years)`,
      ),
    );
  return blocks(
    title('💵', 'Dividend income, next 12 months', `About ${rupees(plan.nextYearRs)} (${rupees(plan.nextYearAfterTaxRs)} after ${DIVIDEND_TAX_PCT}% tax)`),
    titled('By month', months.length > 0 ? months : [bullet('nothing declared or expected yet')]),
    stocks.length > 0 ? titled('By stock', stocks) : null,
    xdSentence(plan.xdDrop),
    note('Expected = last year repeated; never guaranteed.'),
  );
}

export function formatIdeas(ideas: Idea[]): string {
  if (ideas.length === 0) return 'No stock has enough good signs lined up right now.';
  const items = ideas.map((idea) =>
    item(
      `${shortSymbol(idea.symbol)}${idea.isHeld ? ' (you hold it)' : ''} · score ${idea.score}`,
      ...idea.reasons.map((reason) => `✓ ${reason}`),
      ...idea.cautions.map((caution) => `⚠️ ${caution}`),
    ),
  );
  return blocks(title('💡', 'Ideas worth researching'), items.join('\n'), note(IDEAS_NOTE));
}

export function formatEvidence(studies: StudyRow[]): string {
  const longest = HORIZONS[HORIZONS.length - 1];
  const rows = studies.filter((row) => row.horizonDays === longest.days).sort((a, b) => (b.medianExcessPct ?? -99) - (a.medianExcessPct ?? -99));
  if (rows.length === 0) return 'No evidence yet: the evidence job runs on Saturdays.';
  const items = rows.map((row) =>
    item(
      KIND_LABELS[row.kind],
      `${move(row.medianExcessPct)} vs ASPI over ${longest.label}`,
      `Beat it ${row.beatMarketPct === null ? NO_VALUE : formatNumber(row.beatMarketPct, 0) + '%'} of ${row.cases} cases`,
      `${studyVerdict(row)}.`,
    ),
  );
  return blocks(title('🔬', 'What happened next on the CSE', `Typical case, ${longest.label}`), items.join('\n'));
}

// /results: newest quarterly report of each held or watched stock, newest period first.
export function formatResults(results: ResultsFigures[]): string {
  if (results.length === 0) return 'No quarterly reports read yet for your stocks. The fundamentals job reads them after the close.';
  const sorted = [...results].sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? ''));
  const items = sorted.slice(0, LIST_LIMIT).map((figures) => {
    const summary = resultsSummary(figures);
    return item(summary.headline, ...summary.lines);
  });
  return blocks(title('🧮', 'Latest results for your stocks'), ...items, note(RESULTS_NOTE));
}

// /directors: every dealing in your stocks, then the market's biggest net buying and selling.
export function formatDirectorDealings(dealings: DirectorDealingRow[], trackedIds: Set<number>, days: number): string {
  const yours = dealings
    .filter((row) => trackedIds.has(row.stockId))
    .slice(0, LIST_LIMIT)
    .map((row) => namedLine(dealingSentence(row)));
  const summaries = summariseByStock(dealings.filter((row) => !trackedIds.has(row.stockId))).filter(isMeaningful);
  const buying = summaries.filter((summary) => summary.lean === 'buying').slice(0, LIST_LIMIT / 2).map((summary) => namedLine(summarySentence(summary)));
  const selling = summaries.filter((summary) => summary.lean === 'selling').slice(0, LIST_LIMIT / 2).map((summary) => namedLine(summarySentence(summary)));
  return blocks(
    title('🗂️', 'Director dealings', `Last ${days} days`),
    titled('Your stocks', yours.length > 0 ? yours : [bullet('none reported')]),
    buying.length > 0 ? titled('Biggest director buying elsewhere', buying) : null,
    selling.length > 0 ? titled('Biggest director selling elsewhere', selling) : null,
    note(DEALINGS_NOTE),
  );
}

const WHALE_HOLDINGS_SHOWN = 5;
const WHALE_MOVES_SHOWN = 8;

function whaleHoldingLine(holding: WhaleWithHoldings['holdings'][number]): string {
  const pct = holding.pct === null ? '' : ` ${formatNumber(holding.pct, 2)}%`;
  const value = holding.valueRs === null ? '' : ` · ${formatRupeesShort(holding.valueRs)}`;
  const change = changeText(holding);
  const details = [`list of ${holding.asOf}${change ? `, ${change} vs the list before` : ''}`];
  if (!holding.inLatestList) details.push(`not in the ${holding.latestListDate} top 20`);
  return [bullet(`${bold(shortSymbol(holding.symbol))}${pct}${value}`), ...details.map((detail) => `${INDENT}${detail}`)].join('\n');
}

function whaleHeadline(whale: WhaleWithHoldings): string {
  const current = whale.holdings.filter((holding) => holding.inLatestList).length;
  return title('🐋', whale.name, `${current} stock(s) in the latest top-20 lists, about ${formatRupeesShort(whale.totalValueRs)} at today's prices`);
}

function feedLine(entry: FeedItem): string {
  return bullet(`${entry.date} ${entry.whaleName} · ${bold(shortSymbol(entry.symbol))}: ${entry.text}`);
}

// /whales: everyone you follow, their biggest current holdings, and the newest moves.
export function formatWhales(whales: WhaleWithHoldings[], feed: FeedItem[]): string {
  if (whales.length === 0) return 'You are not following any investors yet. Add them (with the ways filings write their name) on the Whales page.';
  const people = whales.map((whale) => {
    const current = whale.holdings.filter((holding) => holding.inLatestList).slice(0, WHALE_HOLDINGS_SHOWN);
    return [whaleHeadline(whale), ...(current.length > 0 ? current.map(whaleHoldingLine) : [bullet('not in any top-20 list on file')])].join('\n');
  });
  return blocks(
    title('🐳', 'Investors you follow'),
    ...people,
    feed.length > 0 ? titled('Latest moves', feed.slice(0, WHALE_MOVES_SHOWN).map(feedLine)) : null,
    note(WHALES_NOTE),
  );
}

// /whale NAME: one investor, every holding on file and their own moves.
export function formatWhale(whale: WhaleWithHoldings | null, feed: FeedItem[], query: string): string {
  if (!whale) return `You are not following anyone matching "${query}". /whales lists who you follow.`;
  const own = feed.filter((entry) => entry.whaleId === whale.id).slice(0, LIST_LIMIT);
  return blocks(
    whaleHeadline(whale),
    (whale.holdings.length > 0 ? whale.holdings.map(whaleHoldingLine) : [bullet('not in any top-20 list on file')]).join('\n'),
    own.length > 0 ? titled('Moves', own.map(feedLine)) : null,
    note(WHALES_NOTE),
  );
}

const QUALITY_NOTE = 'From the latest report on file. Describes the business, not where the share price goes next.';

// /quality SYMBOL: the scores, every red flag, and which F-score checks failed.
export function formatQuality(symbol: string, report: QualityReport): string {
  const scores: string[] = [];
  const score = report.piotroski;
  if (score && score.known > 0) {
    scores.push(field('F-score', `${score.passed}/${score.known} (${VERDICT_LABELS[score.verdict]})`));
    scores.push(...score.tests.filter((test) => test.passed === false).map((test) => `${INDENT}✗ ${test.label}${test.detail ? ` (${test.detail})` : ''}`));
  }
  if (report.altman) scores.push(field('Altman Z', `${report.altman.z.toFixed(2)} (${ZONE_LABELS[report.altman.zone]})`));
  else if (report.altmanNote) scores.push(field('Altman Z', report.altmanNote));
  const flags =
    report.flags.length === 0
      ? '✅ No red flags in the figures on file.'
      : titled('Red flags', report.flags.map((flag) => `${flag.severity === 'warn' ? '⚠️' : '•'} ${flag.text}`));
  return blocks(
    title('🩺', `Quality and red flags: ${shortSymbol(symbol)}`, report.periodEnd ? `Report for the period to ${report.periodEnd}` : 'No report read yet'),
    scores.join('\n'),
    flags,
    note(QUALITY_NOTE),
  );
}

// /quality with no symbol: one line per stock you hold, red flags first.
export function formatQualityList(items: { symbol: string; report: QualityReport }[]): string {
  if (items.length === 0) return 'You have no holdings yet. Try /quality JKH for one stock.';
  const withWarnings = (entry: { report: QualityReport }) => entry.report.flags.some((flag) => flag.severity === 'warn') || entry.report.altman?.zone === 'distress';
  const sorted = [...items].sort((a, b) => Number(withWarnings(b)) - Number(withWarnings(a)));
  const lines = sorted.map((entry) => {
    const summary = qualitySummary(entry.symbol, entry.report) ?? `${entry.symbol}: no report figures yet`;
    const [name, rest] = splitName(summary);
    return `${withWarnings(entry) ? '⚠️' : '•'} ${name ? `${bold(name)}: ${rest}` : rest}`;
  });
  return blocks(title('🩺', 'Quality of the stocks you hold', 'Red flags first'), lines.slice(0, LIST_LIMIT * 2).join('\n'), 'Details: /quality SYMBOL', note(QUALITY_NOTE));
}

const GROUPS_NOTE = 'A group = listed companies where one holds 20% or more of another (top-20 shareholder lists). They tend to move together.';

// /groups: your holdings by business group.
export function formatGroups(exposures: GroupExposure[], holdingCount: number): string {
  if (holdingCount === 0) return 'You have no holdings yet.';
  if (exposures.length === 0) return blocks('None of your stocks belong to the same business group.', note(GROUPS_NOTE));
  const items = exposures.map((exposure) => {
    const mark = exposure.weightPct >= GROUP_WARNING_PCT ? '⚠️' : '▸';
    return `${mark} ${bold(`${exposure.groupName} group`)}: ${formatNumber(exposure.weightPct, 1)}% (${formatRupeesShort(exposure.valueRs)})\n${INDENT}${exposure.symbols.map(shortSymbol).join(', ')}`;
  });
  return blocks(title('🏢', 'Your money by business group'), items.join('\n'), note(GROUPS_NOTE));
}
