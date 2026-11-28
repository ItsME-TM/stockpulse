// Job: quarterly report PDFs -> "twenty largest shareholders" lists (shareholder_snapshots) for the Whales tab. No LLM.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { getTrackedStockIds } from '@/lib/db/tracked';
import { clearCache, HOLDERS_TAG } from '@/lib/db/cache';
import { Deadline } from '@/lib/jobs/deadline';
import { pdfPages } from '@/lib/pdf/text';
import { politeFetch } from '@/lib/scraping/fetcher';
import { fetchFinancialReports } from '@/lib/sources/cse';
import { saveReportList } from '@/lib/fundamentals/store';
import { parseTopHolders } from '@/lib/whales/shareholders';
import { loadReportsToRead, markHoldersRead, refreshMoves, ReportToRead, saveSnapshot } from '@/lib/whales/store';

export const maxDuration = 60;

const LISTS_PER_CALL = 8; // CSE report lists fetched per call for stocks nobody has listed yet
const LIST_RECHECK_DAYS = 7; // new quarterly reports appear once a quarter
const TIME_FOR_ONE_LIST_MS = 25_000; // keep time to read some PDFs after the lists
const TIME_FOR_ONE_PDF_MS = 12_000; // download + text of one report (no LLM)

// Reads the top-20 shareholder list from the newest two quarterly reports of every stock and saves what changed
// between them (holder_moves). The fundamentals job skips stocks TradingView covers, so their report lists are
// fetched here first (same table, same helper).
const handler = createJobRoute('shareholders', async () => {
  const deadline = new Deadline();
  const trackedIds = new Set(await getTrackedStockIds());
  const listsChecked = await checkReportLists(deadline, trackedIds);

  const due = await loadReportsToRead(trackedIds);
  let read = 0;
  let found = 0;
  for (const report of due) {
    if (!deadline.hasTimeFor(TIME_FOR_ONE_PDF_MS)) break;
    read += 1;
    if (await readOneReport(report)) found += 1;
  }

  if (found > 0) clearCache(HOLDERS_TAG); // business groups are built from these lists
  const remaining = due.length - read;
  const note = `${listsChecked} report lists checked; ${read} reports read; ${found} shareholder lists saved`;
  return { processed: listsChecked + read, remaining, note };
});

async function stocksWithListDue(trackedIds: Set<number>): Promise<{ id: number; symbol: string }[]> {
  const db = getServiceClient();
  const since = new Date(Date.now() - LIST_RECHECK_DAYS * 86_400_000).toISOString();
  const [{ data: stocks }, { data: checked }] = await Promise.all([
    db.from('stocks').select('id, symbol').eq('is_active', true),
    db.from('stock_fundamentals').select('stock_id').gte('reports_checked_at', since),
  ]);
  const fresh = new Set((checked ?? []).map((row) => row.stock_id as number));
  const due = (stocks ?? []).filter((stock) => !fresh.has(stock.id));
  return due.sort((a, b) => Number(trackedIds.has(b.id)) - Number(trackedIds.has(a.id)));
}

async function checkReportLists(deadline: Deadline, trackedIds: Set<number>): Promise<number> {
  let checked = 0;
  for (const stock of (await stocksWithListDue(trackedIds)).slice(0, LISTS_PER_CALL)) {
    if (!deadline.hasTimeFor(TIME_FOR_ONE_LIST_MS)) break;
    try {
      await saveReportList(stock.id, await fetchFinancialReports(stock.symbol));
      checked += 1;
    } catch (error) {
      console.error('shareholders list', stock.symbol, error);
    }
  }
  return checked;
}

// true when a list was found and saved. A failure is recorded on the report so it is not retried every run.
async function readOneReport(report: ReportToRead): Promise<boolean> {
  try {
    const response = await politeFetch(report.url);
    if (!response.ok) throw new Error(`PDF download -> ${response.status}`);
    const pages = await pdfPages(new Uint8Array(await response.arrayBuffer()));
    const list = parseTopHolders(pages);
    if (!list) {
      await markHoldersRead(report.report_id, 'none');
      return false;
    }
    await saveSnapshot(report, list);
    await markHoldersRead(report.report_id, 'ok', list.publicHoldingPct);
    await refreshMoves(report.stock_id);
    return true;
  } catch (error) {
    console.error('shareholders read', report.report_id, error);
    await markHoldersRead(report.report_id, 'failed');
    return false;
  }
}

export { handler as GET, handler as POST };
