// Database side of the Whales feature (service client): which reports still need their top-20 list read, and saving it.
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, todaySLT } from '@/lib/dates';
import { isPartialReport } from '@/lib/fundamentals/reports';
import { holderKey, splitHeldThrough } from './names';
import { MoveForAlert } from './alerts';
import { diffLists, ListEntry } from './moves';
import { TopHoldersList } from './shareholders';

const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request
const MAX_PAGES = 10;
const LOOK_BACK_DAYS = 400; // the last four or five quarterly reports
const LISTS_PER_STOCK = 2; // the newest two lists are enough to see who came in, went up, went down or left
const ROWS_FOR_TWO_LISTS = 41; // two lists of up to 20 rows, plus one so the second date is always reached

export interface ReportToRead {
  report_id: number;
  stock_id: number;
  title: string;
  url: string;
  period_end: string;
  uploaded_at: string | null;
  holders_status: string | null;
}

async function loadRecentReports(): Promise<ReportToRead[]> {
  const db = getServiceClient();
  const since = addDays(todaySLT(), -LOOK_BACK_DAYS);
  const reports: ReportToRead[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE;
    const { data, error } = await db
      .from('financial_reports')
      .select('report_id, stock_id, title, url, period_end, uploaded_at, holders_status')
      .gte('period_end', since)
      .order('report_id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Loading reports failed: ${error.message}`);
    reports.push(...((data ?? []) as ReportToRead[]));
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return reports;
}

// Pure: per stock, the newest two full reports (errata skipped; a revised upload of the same period wins), still unread.
export function pickReportsToRead(reports: ReportToRead[], trackedIds: Set<number>): ReportToRead[] {
  const byStock = new Map<number, ReportToRead[]>();
  for (const report of reports) {
    if (isPartialReport(report.title)) continue;
    const list = byStock.get(report.stock_id) ?? [];
    list.push(report);
    byStock.set(report.stock_id, list);
  }

  const toRead: ReportToRead[] = [];
  for (const list of byStock.values()) {
    list.sort((a, b) => b.period_end.localeCompare(a.period_end) || (b.uploaded_at ?? '').localeCompare(a.uploaded_at ?? ''));
    const onePerPeriod: ReportToRead[] = [];
    for (const report of list) {
      if (onePerPeriod.some((kept) => kept.period_end === report.period_end)) continue;
      onePerPeriod.push(report);
    }
    toRead.push(...onePerPeriod.slice(0, LISTS_PER_STOCK).filter((report) => report.holders_status === null));
  }

  // Held and watched stocks first, then the newest reports.
  return toRead.sort(
    (a, b) => Number(trackedIds.has(b.stock_id)) - Number(trackedIds.has(a.stock_id)) || b.period_end.localeCompare(a.period_end),
  );
}

export async function loadReportsToRead(trackedIds: Set<number>): Promise<ReportToRead[]> {
  return pickReportsToRead(await loadRecentReports(), trackedIds);
}

export async function markHoldersRead(reportId: number, status: 'ok' | 'none' | 'failed', publicHoldingPct: number | null = null) {
  const db = getServiceClient();
  const { error } = await db
    .from('financial_reports')
    .update({ holders_status: status, holders_checked_on: todaySLT(), public_holding_pct: publicHoldingPct })
    .eq('report_id', reportId);
  throwIfWriteFailed(error, 'Saving shareholder-list status');
}

// Replaces the list for that stock and date (a re-read or a revised report must not leave old ranks behind).
export async function saveSnapshot(report: ReportToRead, list: TopHoldersList): Promise<string> {
  const db = getServiceClient();
  const asOf = list.asOf ?? report.period_end;
  const publishedOn = report.uploaded_at ? report.uploaded_at.slice(0, 10) : null;

  const { error: deleteError } = await db.from('shareholder_snapshots').delete().eq('stock_id', report.stock_id).eq('as_of', asOf);
  throwIfWriteFailed(deleteError, 'Clearing old shareholder list');

  const rows = list.holders.map((holder) => ({
    stock_id: report.stock_id,
    as_of: asOf,
    rank: holder.rank,
    holder_name: holder.name,
    holder_key: holderKey(holder.name),
    held_through: splitHeldThrough(holder.name).heldThrough,
    shares: holder.shares,
    pct: holder.pct,
    report_id: report.report_id,
    published_on: publishedOn,
  }));
  const { error } = await db.from('shareholder_snapshots').insert(rows);
  throwIfWriteFailed(error, 'Saving shareholder list');
  return asOf;
}

async function loadList(stockId: number, asOf: string): Promise<ListEntry[]> {
  const db = getServiceClient();
  const { data, error } = await db.from('shareholder_snapshots').select('holder_key, holder_name, shares, pct').eq('stock_id', stockId).eq('as_of', asOf);
  if (error) throw new Error(`Loading shareholder list failed: ${error.message}`);
  return (data ?? []).map((row) => ({
    holder_key: row.holder_key as string,
    holder_name: row.holder_name as string,
    shares: Number(row.shares),
    pct: row.pct === null ? null : Number(row.pct),
  }));
}

// Compares the newest two lists of a stock and saves what changed. Lists can be read newest-first, so this runs
// after every save: the moves appear as soon as both lists are in. Existing moves are kept (their alert state too).
export async function refreshMoves(stockId: number): Promise<number> {
  const db = getServiceClient();
  const { data: dates, error } = await db
    .from('shareholder_snapshots')
    .select('as_of, published_on')
    .eq('stock_id', stockId)
    .order('as_of', { ascending: false })
    .limit(ROWS_FOR_TWO_LISTS);
  if (error) throw new Error(`Loading shareholder list dates failed: ${error.message}`);
  const listDates = (dates ?? []).filter((row, index, all) => all.findIndex((other) => other.as_of === row.as_of) === index);
  if (listDates.length < 2) return 0;

  const [newest, previous] = listDates;
  const moves = diffLists(await loadList(stockId, previous.as_of), await loadList(stockId, newest.as_of));
  if (moves.length === 0) return 0;

  const rows = moves.map((move) => ({
    stock_id: stockId,
    as_of: newest.as_of,
    previous_as_of: previous.as_of,
    holder_key: move.holderKey,
    holder_name: move.holderName,
    move: move.move,
    shares_before: move.sharesBefore,
    shares_after: move.sharesAfter,
    pct_before: move.pctBefore,
    pct_after: move.pctAfter,
    published_on: newest.published_on,
  }));
  const { error: writeError } = await db.from('holder_moves').upsert(rows, { onConflict: 'stock_id,as_of,holder_key', ignoreDuplicates: true });
  throwIfWriteFailed(writeError, 'Saving shareholder moves');
  return moves.length;
}

const ALERT_BATCH = 500;

export interface UnalertedMoves {
  moves: MoveForAlert[];
  newestCreatedAt: string | null; // mark everything up to here as looked at, after the digest is sent
}

// Top-20 changes the digest has not looked at yet, oldest first (a backlog is worked through over a few digests).
export async function loadUnalertedMoves(): Promise<UnalertedMoves> {
  const db = getServiceClient();
  const { data, error } = await db
    .from('holder_moves')
    .select('stock_id, as_of, holder_key, holder_name, move, shares_before, shares_after, pct_before, pct_after, published_on, created_at, stocks(symbol)')
    .is('alerted_at', null)
    .order('created_at', { ascending: true })
    .limit(ALERT_BATCH);
  if (error) throw new Error(`Loading shareholder moves failed: ${error.message}`);
  const rows = (data ?? []) as any[];
  const numberOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));
  const moves = rows.map((row) => ({
    stock_id: Number(row.stock_id),
    symbol: (Array.isArray(row.stocks) ? row.stocks[0] : row.stocks)?.symbol ?? '?',
    as_of: row.as_of,
    holder_key: row.holder_key,
    holder_name: row.holder_name,
    move: row.move,
    shares_before: numberOrNull(row.shares_before),
    shares_after: numberOrNull(row.shares_after),
    pct_before: numberOrNull(row.pct_before),
    pct_after: numberOrNull(row.pct_after),
    published_on: row.published_on,
  }));
  return { moves, newestCreatedAt: rows.at(-1)?.created_at ?? null };
}

export async function markMovesAlerted(newestCreatedAt: string | null): Promise<void> {
  if (!newestCreatedAt) return;
  const db = getServiceClient();
  const { error } = await db.from('holder_moves').update({ alerted_at: new Date().toISOString() }).is('alerted_at', null).lte('created_at', newestCreatedAt);
  throwIfWriteFailed(error, 'Marking shareholder moves as alerted');
}
