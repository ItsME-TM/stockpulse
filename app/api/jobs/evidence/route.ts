// Job (Saturdays): event studies, how stocks did vs the ASPI after director buys, results, unusual trading and top-20 stake changes.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { addDays, todaySLT } from '@/lib/dates';
import { loadAspi, loadCloses } from '@/lib/performance/load';
import { resultsSummary } from '@/lib/fundamentals/results';
import { READ_STATUSES } from '@/lib/fundamentals/store';
import { MEANINGFUL_DEALING_RS } from '@/lib/directors/dealings';
import { EventKind, runStudies, StockEvent } from '@/lib/evidence/studies';
import { resolveOwner } from '@/lib/db/owner';
import { loadWhales } from '@/lib/whales/load';
import { moveEvents } from '@/lib/whales/evidence';

export const maxDuration = 60;

const LOOKBACK_DAYS = 730;
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;
const CLOSES_IN_PARALLEL = 10; // Supabase handles this many small queries at once without slowing down
const PRICE_SIGNALS: EventKind[] = ['volume_spike', 'accumulation', 'breakout', 'large_trades'];

async function pagedRows(build: (from: number, to: number) => PromiseLike<{ data: any[] | null }>): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data } = await build(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return rows;
}

async function loadEvents(since: string): Promise<StockEvent[]> {
  const db = getServiceClient();
  const [dealings, reports, activity] = await Promise.all([
    pagedRows((from, to) => db.from('director_dealings').select('stock_id, announced_on, bought_value, sold_value').gte('announced_on', since).order('announcement_id').range(from, to)),
    pagedRows((from, to) =>
      db
        .from('financial_reports')
        .select('report_id, stock_id, uploaded_at, period_end, months, profit_cumulative, profit_cumulative_prior')
        .in('status', READ_STATUSES)
        .gte('uploaded_at', since)
        .order('report_id')
        .range(from, to),
    ),
    pagedRows((from, to) =>
      db
        .from('activity_signals')
        .select('stock_id, trade_date, signal_type, risk_level')
        .in('signal_type', PRICE_SIGNALS)
        .gte('trade_date', since)
        .order('trade_date')
        .order('stock_id')
        .range(from, to),
    ),
  ]);

  const events: StockEvent[] = [];
  for (const row of dealings) {
    const net = Number(row.bought_value) - Number(row.sold_value);
    if (!row.announced_on || Math.abs(net) < MEANINGFUL_DEALING_RS) continue;
    events.push({ stockId: row.stock_id, date: row.announced_on, kind: net > 0 ? 'director_buy' : 'director_sell' });
  }
  for (const row of reports) {
    if (!row.uploaded_at) continue;
    const verdict = resultsSummary({
      symbol: '',
      periodEnd: row.period_end,
      months: row.months,
      epsCumulative: null,
      epsCumulativePrior: null,
      revenueCumulative: null,
      revenueCumulativePrior: null,
      profitCumulative: row.profit_cumulative === null ? null : Number(row.profit_cumulative),
      profitCumulativePrior: row.profit_cumulative_prior === null ? null : Number(row.profit_cumulative_prior),
      url: null,
    }).verdict;
    if (verdict === 'strong') events.push({ stockId: row.stock_id, date: String(row.uploaded_at).slice(0, 10), kind: 'results_strong' });
    if (verdict === 'weak') events.push({ stockId: row.stock_id, date: String(row.uploaded_at).slice(0, 10), kind: 'results_weak' });
  }
  for (const row of activity) {
    if (row.risk_level === 'high') continue; // likely pump-and-dump: a different story
    events.push({ stockId: row.stock_id, date: row.trade_date, kind: row.signal_type as EventKind });
  }
  events.push(...(await loadHolderMoveEvents(since)));
  return events;
}

// Top-20 list changes (Whales feature): any big stake raise, and the owner's followed investors buying in.
async function loadHolderMoveEvents(since: string): Promise<StockEvent[]> {
  const db = getServiceClient();
  const [moves, ownerId] = await Promise.all([
    pagedRows((from, to) =>
      db
        .from('holder_moves')
        .select('stock_id, holder_key, move, pct_before, pct_after, published_on')
        .in('move', ['new', 'increased'])
        .gte('published_on', since)
        .order('stock_id')
        .order('as_of')
        .order('holder_key')
        .range(from, to),
    ),
    resolveOwner(db),
  ]);
  const whales = ownerId ? await loadWhales(db, ownerId) : [];
  const rows = moves.map((row) => ({
    ...row,
    pct_before: row.pct_before === null ? null : Number(row.pct_before),
    pct_after: row.pct_after === null ? null : Number(row.pct_after),
  }));
  return moveEvents(rows, whales);
}

async function closesFor(stockIds: number[], since: string): Promise<Map<number, [string, number][]>> {
  const db = getServiceClient();
  const closes = new Map<number, [string, number][]>();
  for (let start = 0; start < stockIds.length; start += CLOSES_IN_PARALLEL) {
    const batch = await loadCloses(db, stockIds.slice(start, start + CLOSES_IN_PARALLEL), since);
    for (const [stockId, series] of batch) closes.set(stockId, series);
  }
  return closes;
}

// Weekly (Saturday): how stocks did after director dealings, results and unusual activity, vs the ASPI -> event_studies.
const handler = createJobRoute('evidence', async () => {
  const since = addDays(todaySLT(), -LOOKBACK_DAYS);
  const events = await loadEvents(since);
  if (events.length === 0) return { processed: 0, note: 'no events saved yet' };

  const stockIds = Array.from(new Set(events.map((event) => event.stockId)));
  const [closes, aspi] = await Promise.all([closesFor(stockIds, since), loadAspi(getServiceClient(), since)]);
  const studies = runStudies(events, closes, aspi);

  const { error } = await getServiceClient()
    .from('event_studies')
    .upsert(
      studies.map((row) => ({
        kind: row.kind,
        horizon_days: row.horizonDays,
        cases: row.cases,
        avg_excess_pct: row.avgExcessPct,
        median_excess_pct: row.medianExcessPct,
        beat_market_pct: row.beatMarketPct,
        avg_return_pct: row.avgReturnPct,
        updated_at: new Date().toISOString(),
      })),
    );
  throwIfWriteFailed(error, 'Saving event studies');
  return { processed: studies.length, note: `${events.length} events across ${stockIds.length} stocks` };
});

export { handler as GET, handler as POST };
