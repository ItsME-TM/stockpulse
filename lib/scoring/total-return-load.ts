// Loads daily closes as total-return series: splits undone and dividends added back (see total-return.ts).
import { SupabaseClient } from '@supabase/supabase-js';
import { loadShareActions } from '@/lib/actions/load';
import { loadCloseBars } from '@/lib/db/history';
import { mergeDividends } from '@/lib/events/income';
import { DatedPrices, totalReturnSeries, XdDividend } from './total-return';

const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request
const MAX_PAGES = 10;

async function loadXdDividends(client: SupabaseClient, stockIds: number[], since: string): Promise<Map<number, XdDividend[]>> {
  const wanted = new Set(stockIds);
  const events: Parameters<typeof mergeDividends>[0] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await client
      .from('corporate_events')
      .select('announcement_id, stock_id, kind, announced_on, xd_date, payment_date, event_date, amount_per_share')
      .eq('kind', 'dividend')
      .gte('xd_date', since)
      .not('amount_per_share', 'is', null)
      .order('announcement_id')
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) throw new Error(`Loading dividends failed: ${error.message}`);
    for (const row of data ?? []) {
      if (!wanted.has(Number(row.stock_id))) continue;
      events.push({
        stockId: Number(row.stock_id),
        symbol: '',
        kind: row.kind,
        announcedOn: row.announced_on,
        xdDate: row.xd_date,
        paymentDate: row.payment_date,
        eventDate: row.event_date,
        amountPerShare: Number(row.amount_per_share),
      } as Parameters<typeof mergeDividends>[0][number]);
    }
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  const byStock = new Map<number, XdDividend[]>();
  // One dividend is often announced twice: merged here, or it would be added back twice.
  for (const dividend of mergeDividends(events)) {
    if (!dividend.xdDate) continue;
    const list = byStock.get(dividend.stockId) ?? [];
    list.push({ xdDate: dividend.xdDate, amountPerShare: dividend.amountPerShare });
    byStock.set(dividend.stockId, list);
  }
  return byStock;
}

export async function loadTotalReturns(client: SupabaseClient, stockIds: number[], since: string, taxPct = 0): Promise<Map<number, DatedPrices>> {
  const [bars, actions, dividends] = await Promise.all([
    loadCloseBars(client, stockIds, since),
    loadShareActions(client, stockIds),
    loadXdDividends(client, stockIds, since),
  ]);
  const series = new Map<number, DatedPrices>();
  for (const stockId of stockIds) {
    const closes: DatedPrices = (bars.get(stockId) ?? []).map((bar) => [bar.trade_date, bar.close]);
    series.set(stockId, totalReturnSeries(closes, actions.get(stockId) ?? [], dividends.get(stockId) ?? [], taxPct));
  }
  return series;
}
