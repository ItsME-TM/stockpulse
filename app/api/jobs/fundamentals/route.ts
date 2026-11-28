// Job: CSE stats and quarterly report PDFs -> earnings, book value and other company numbers.
import { createJobRoute } from '@/lib/jobs/runner';
import { clearCache, MARKET_DATA_TAG } from '@/lib/db/cache';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStockIds } from '@/lib/db/tracked';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, todaySLT } from '@/lib/dates';
import { Deadline, OutOfTimeError } from '@/lib/jobs/deadline';
import { askJson, BudgetExhaustedError } from '@/lib/llm/openrouter';
import { callsUsedToday } from '@/lib/llm/budget';
import { FINANCIALS_SYSTEM } from '@/lib/llm/prompts/prompts';
import { FinancialReportOutput, financialReportSchema } from '@/lib/llm/schemas';
import { politeFetch } from '@/lib/scraping/fetcher';
import { pdfPages, pickStatementPages } from '@/lib/pdf/text';
import { fetchCompanyStats, fetchFinancialReports } from '@/lib/sources/cse';
import { queueFullYearReportIfNeeded, recomputeFundamentals, saveReportList } from '@/lib/fundamentals/store';

export const maxDuration = 60;

const STATS_PER_CALL = 30; // one CSE call each, about 1s apart
const LISTS_PER_CALL = 8; // report lists checked per call before reading PDFs
const LIST_RECHECK_DAYS = 7; // new interim reports appear once a quarter
const TRACKED_LIST_RECHECK_HOURS = 20; // held/watched stocks: once per run day (results-day alerts)
const DAILY_REPORT_CAP = 60; // PDFs read by the LLM per day
const LEAVE_BUDGET_FOR_CORE_JOBS = 450; // stop when today's LLM calls reach this (news + analysis come first)
const MAX_ATTEMPTS = 2;
const TIME_FOR_ONE_REPORT_MS = 30_000; // PDF download + parse + one LLM call
const TIME_FOR_ONE_LIST_MS = 35_000; // keep enough time to read at least one report after the lists
const OLDEST_USEFUL_REPORT_DAYS = 800; // older reports are of no use for current ratios
const TRADINGVIEW_FRESH_DAYS = 10; // stocks with TradingView earnings newer than this need no PDF reading
const REREADS_PER_CALL = 3; // tracked stocks' newest report read again for the balance sheet / cash flow figures
const CURRENT_EXTRACT_VERSION = 2; // 2 = also balance sheet and cash flow (quality scores)
const UNIT_MULTIPLIER: Record<FinancialReportOutput['amounts_unit'], number> = { units: 1, thousands: 1_000, millions: 1_000_000 };

// ?stats=1 : CSE price statistics (52-week range, beta, shares issued ...) for every stock -> stock_stats.
// default  : check CSE report lists, then read queued interim-report PDFs with the LLM -> financial_reports,
//            stock_fundamentals (EPS, book value, ROE ...). Capped per day so news and analysis keep their LLM budget.
//            Only for stocks the TradingView ratios job does not cover, so the LLM is used where it adds something.
const handler = createJobRoute('fundamentals', async (request) => {
  const deadline = new Deadline();
  if (request.nextUrl.searchParams.get('stats') === '1') return runStatsSync(deadline);
  return runReports(deadline);
});

async function trackedFirst<T extends { id: number }>(stocks: T[]): Promise<T[]> {
  const tracked = new Set(await getTrackedStockIds());
  return [...stocks].sort((a, b) => Number(tracked.has(b.id)) - Number(tracked.has(a.id)));
}

// Stocks with recent TradingView earnings figures (see the ratios job), so no PDF reading is needed.
// Held and watched stocks are never skipped: their new reports drive the results-day alert.
async function stockIdsCoveredByTradingView(): Promise<Set<number>> {
  const db = getServiceClient();
  const since = new Date(Date.now() - TRADINGVIEW_FRESH_DAYS * 86_400_000).toISOString();
  const [{ data }, tracked] = await Promise.all([
    db.from('stock_ratios').select('stock_id').gte('updated_at', since).or('eps_ttm.not.is.null,pbv.not.is.null'),
    getTrackedStockIds(),
  ]);
  const trackedIds = new Set(tracked);
  return new Set((data ?? []).map((row) => row.stock_id as number).filter((stockId) => !trackedIds.has(stockId)));
}

async function runStatsSync(deadline: Deadline) {
  const db = getServiceClient();
  const todayStart = `${todaySLT()}T00:00:00+05:30`;
  const [{ data: stocks }, { data: fresh }] = await Promise.all([
    db.from('stocks').select('id, symbol').eq('is_active', true),
    db.from('stock_stats').select('stock_id').gte('updated_at', todayStart),
  ]);
  const freshIds = new Set((fresh ?? []).map((row) => row.stock_id));
  const due = await trackedFirst((stocks ?? []).filter((stock) => !freshIds.has(stock.id)));

  let processed = 0;
  for (const stock of due.slice(0, STATS_PER_CALL)) {
    if (!deadline.hasTimeFor(5_000)) break;
    processed += 1;
    let stats;
    try {
      stats = await fetchCompanyStats(stock.symbol);
    } catch {
      continue; // CSE hiccup: the next run retries this stock
    }
    const { error } = await db.from('stock_stats').upsert({
      stock_id: stock.id,
      shares_issued: stats?.sharesIssued ?? null,
      par_value: stats?.parValue ?? null,
      last_price: stats?.lastPrice ?? null,
      previous_close: stats?.previousClose ?? null,
      change_pct: stats?.changePct ?? null,
      market_cap: stats?.marketCap ?? null,
      market_cap_pct: stats?.marketCapPct ?? null,
      high_52w: stats?.high52w ?? null,
      low_52w: stats?.low52w ?? null,
      ytd_high: stats?.ytdHigh ?? null,
      ytd_low: stats?.ytdLow ?? null,
      all_time_high: stats?.allTimeHigh ?? null,
      all_time_low: stats?.allTimeLow ?? null,
      beta_aspi: stats?.betaAspi ?? null,
      beta_spsl: stats?.betaSpsl ?? null,
      volume_12m: stats?.volume12m ?? null,
      turnover_ytd: stats?.turnoverYtd ?? null,
      isin: stats?.isin ?? null,
      updated_at: new Date().toISOString(),
    });
    throwIfWriteFailed(error, 'Saving stock stats');
  }
  clearCache(MARKET_DATA_TAG);
  return { processed, remaining: Math.max(0, due.length - processed) };
}

async function runReports(deadline: Deadline) {
  const covered = await stockIdsCoveredByTradingView();
  const listsChecked = await checkReportLists(deadline, covered);
  const { read, stopReason } = await readQueuedReports(deadline, covered);
  const reread = stopReason ? 0 : await rereadForQualityScores(deadline);

  const pending = await countPendingReports(covered);
  const listsDue = (await stocksWithListDue(covered)).length;
  const remaining = stopReason ? 0 : pending + listsDue;
  const note = [
    `${listsChecked} report lists checked`,
    `${read} reports read`,
    reread > 0 ? `${reread} re-read for quality scores` : null,
    `${covered.size} stocks covered by TradingView (skipped)`,
    stopReason,
  ]
    .filter(Boolean)
    .join('; ');
  if (read + reread > 0) clearCache(MARKET_DATA_TAG);
  return { processed: listsChecked + read + reread, remaining, llmCalls: read + reread, note };
}

async function countPendingReports(covered: Set<number>): Promise<number> {
  const db = getServiceClient();
  const { data } = await db
    .from('financial_reports')
    .select('stock_id')
    .eq('status', 'pending')
    .gte('period_end', addDays(todaySLT(), -OLDEST_USEFUL_REPORT_DAYS))
    .limit(1000);
  return (data ?? []).filter((row) => !covered.has(row.stock_id)).length;
}

// Other stocks: weekly. Held and watched stocks: every day, so results are noticed the day they come out.
async function stocksWithListDue(covered: Set<number>): Promise<{ id: number; symbol: string }[]> {
  const db = getServiceClient();
  const weekAgo = new Date(Date.now() - LIST_RECHECK_DAYS * 86_400_000).toISOString();
  const dayAgo = new Date(Date.now() - TRACKED_LIST_RECHECK_HOURS * 3_600_000).toISOString();
  const [{ data: stocks }, { data: checked }, tracked] = await Promise.all([
    db.from('stocks').select('id, symbol').eq('is_active', true),
    db.from('stock_fundamentals').select('stock_id, reports_checked_at').gte('reports_checked_at', weekAgo),
    getTrackedStockIds(),
  ]);
  const trackedIds = new Set(tracked);
  const lastChecked = new Map<number, string>((checked ?? []).map((row) => [row.stock_id as number, row.reports_checked_at as string]));
  const due = (stocks ?? []).filter((stock) => {
    if (covered.has(stock.id)) return false;
    const checkedAt = lastChecked.get(stock.id);
    if (!checkedAt) return true;
    return trackedIds.has(stock.id) && checkedAt < dayAgo;
  });
  return trackedFirst(due);
}

async function checkReportLists(deadline: Deadline, covered: Set<number>): Promise<number> {
  let checked = 0;
  for (const stock of (await stocksWithListDue(covered)).slice(0, LISTS_PER_CALL)) {
    if (!deadline.hasTimeFor(TIME_FOR_ONE_LIST_MS)) break;
    try {
      await saveReportList(stock.id, await fetchFinancialReports(stock.symbol));
      checked += 1;
    } catch (error) {
      console.error('fundamentals list', stock.symbol, error);
    }
  }
  return checked;
}

async function readQueuedReports(deadline: Deadline, covered: Set<number>): Promise<{ read: number; stopReason: string | null }> {
  const db = getServiceClient();
  const today = todaySLT();
  const { count: readToday } = await db.from('financial_reports').select('report_id', { count: 'exact', head: true }).eq('attempted_on', today);
  if ((readToday ?? 0) >= DAILY_REPORT_CAP) return { read: 0, stopReason: `daily cap of ${DAILY_REPORT_CAP} reports reached` };

  const { data: queued } = await db
    .from('financial_reports')
    .select('report_id, stock_id, url, period_end, attempts')
    .eq('status', 'pending')
    .gte('period_end', addDays(today, -OLDEST_USEFUL_REPORT_DAYS))
    .order('period_end', { ascending: false })
    .limit(500); // many may belong to stocks TradingView covers, which are skipped
  const tracked = new Set(await getTrackedStockIds());
  const ordered = (queued ?? []).filter((report) => !covered.has(report.stock_id)).sort((a, b) => Number(tracked.has(b.stock_id)) - Number(tracked.has(a.stock_id)));

  let read = 0;
  for (const report of ordered.slice(0, DAILY_REPORT_CAP - (readToday ?? 0))) {
    if (!deadline.hasTimeFor(TIME_FOR_ONE_REPORT_MS)) break;
    if ((await callsUsedToday()) >= LEAVE_BUDGET_FOR_CORE_JOBS) return { read, stopReason: 'LLM budget kept for news and analysis' };
    try {
      await readOneReport(report, today, deadline);
      read += 1;
    } catch (error) {
      if (error instanceof OutOfTimeError) break;
      if (error instanceof BudgetExhaustedError) return { read, stopReason: 'LLM daily budget used up' };
      await markFailed(report.report_id, Number(report.attempts ?? 0) + 1, today, error);
      read += 1;
    }
  }
  return { read, stopReason: null };
}

// Held and watched stocks: their newest report, read before the balance sheet / cash flow figures were asked for, is read once more.
// The report keeps its status either way, so a failed re-read never hides the figures it already has.
async function rereadForQualityScores(deadline: Deadline): Promise<number> {
  const db = getServiceClient();
  const tracked = await getTrackedStockIds();
  if (tracked.length === 0) return 0;
  const { data } = await db
    .from('financial_reports')
    .select('report_id, stock_id, url, period_end, extract_version')
    .in('stock_id', tracked)
    .eq('status', 'ok')
    .order('period_end', { ascending: false })
    .limit(tracked.length * 12);

  const newestPerStock = new Map<number, { report_id: number; stock_id: number; url: string; extract_version: number }>();
  for (const row of data ?? []) {
    if (!newestPerStock.has(row.stock_id)) newestPerStock.set(row.stock_id, row);
  }
  const due = Array.from(newestPerStock.values()).filter((row) => row.extract_version < CURRENT_EXTRACT_VERSION);

  const today = todaySLT();
  let reread = 0;
  for (const report of due.slice(0, REREADS_PER_CALL)) {
    if (!deadline.hasTimeFor(TIME_FOR_ONE_REPORT_MS)) break;
    if ((await callsUsedToday()) >= LEAVE_BUDGET_FOR_CORE_JOBS) break;
    try {
      await readOneReport(report, today, deadline);
    } catch (error) {
      if (error instanceof OutOfTimeError || error instanceof BudgetExhaustedError) break;
      // Gave it a go: don't try again every day. The old figures stay.
      const message = error instanceof Error ? error.message : String(error);
      await db.from('financial_reports').update({ extract_version: CURRENT_EXTRACT_VERSION, error: `re-read: ${message}`.slice(0, 500) }).eq('report_id', report.report_id);
    }
    reread += 1;
  }
  return reread;
}

async function readOneReport(report: { report_id: number; stock_id: number; url: string }, today: string, deadline: Deadline) {
  const db = getServiceClient();
  const response = await politeFetch(report.url);
  if (!response.ok) throw new Error(`PDF download -> ${response.status}`);
  const pages = await pdfPages(new Uint8Array(await response.arrayBuffer()));
  const statementPages = pickStatementPages(pages);

  if (statementPages.length === 0) {
    // Scanned (image-only) PDFs have no text to read; only a manual correction can fill these in.
    const { error } = await db
      .from('financial_reports')
      .update({ status: 'no_text', error: 'no readable statement pages (scanned PDF?)', attempted_on: today, updated_at: new Date().toISOString() })
      .eq('report_id', report.report_id);
    throwIfWriteFailed(error, 'Saving report status');
    return;
  }

  const { data, model } = await askJson(FINANCIALS_SYSTEM, statementPages.join('\n\n'), financialReportSchema, deadline);
  if (data.months === null) throw new Error('model could not tell how many months the figures cover');
  const multiplier = UNIT_MULTIPLIER[data.amounts_unit];
  const scaled = (value: number | null) => (value === null ? null : value * multiplier);

  const { data: saved, error } = await db
    .from('financial_reports')
    .update({
      status: 'ok',
      error: null,
      attempted_on: today,
      currency: data.currency?.toUpperCase() ?? 'LKR',
      months: data.months,
      eps_cumulative: data.eps_cumulative,
      eps_cumulative_prior: data.eps_cumulative_prior,
      revenue_cumulative: scaled(data.revenue_cumulative),
      revenue_cumulative_prior: scaled(data.revenue_cumulative_prior),
      profit_cumulative: scaled(data.profit_cumulative),
      profit_cumulative_prior: scaled(data.profit_cumulative_prior),
      equity: scaled(data.equity_attributable),
      nav_per_share: data.nav_per_share,
      total_assets: scaled(data.total_assets),
      total_assets_prior: scaled(data.total_assets_prior),
      current_assets: scaled(data.current_assets),
      current_assets_prior: scaled(data.current_assets_prior),
      current_liabilities: scaled(data.current_liabilities),
      current_liabilities_prior: scaled(data.current_liabilities_prior),
      total_liabilities: scaled(data.total_liabilities),
      long_term_borrowings: scaled(data.long_term_borrowings),
      long_term_borrowings_prior: scaled(data.long_term_borrowings_prior),
      trade_receivables: scaled(data.trade_receivables),
      trade_receivables_prior: scaled(data.trade_receivables_prior),
      retained_earnings: scaled(data.retained_earnings),
      operating_profit_cumulative: scaled(data.operating_profit_cumulative),
      gross_profit_cumulative: scaled(data.gross_profit_cumulative),
      gross_profit_cumulative_prior: scaled(data.gross_profit_cumulative_prior),
      operating_cash_flow_cumulative: scaled(data.operating_cash_flow_cumulative),
      operating_cash_flow_cumulative_prior: scaled(data.operating_cash_flow_cumulative_prior),
      extract_version: CURRENT_EXTRACT_VERSION,
      model,
      updated_at: new Date().toISOString(),
    })
    .eq('report_id', report.report_id)
    .select('period_end, months')
    .single();
  throwIfWriteFailed(error, 'Saving report figures');

  await queueFullYearReportIfNeeded(report.stock_id, saved?.period_end ?? null, data.months);
  await recomputeFundamentals(report.stock_id);
}

async function markFailed(reportId: number, attempts: number, today: string, error: unknown) {
  const db = getServiceClient();
  const message = error instanceof Error ? error.message : String(error);
  const { error: writeError } = await db
    .from('financial_reports')
    .update({
      status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
      attempts,
      attempted_on: today,
      error: message.slice(0, 500),
      updated_at: new Date().toISOString(),
    })
    .eq('report_id', reportId);
  throwIfWriteFailed(writeError, 'Saving report failure');
}

export { handler as GET, handler as POST };
