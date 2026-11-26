// Job: scans prices, volumes and announcements for unusual activity -> activity_signals.
import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { throwIfWriteFailed } from '@/lib/db/write';
import { loadRecentBarsForAllStocks } from '@/lib/db/history';
import { addDays, todaySLT } from '@/lib/dates';
import { averageTurnover, detectActivity, percentMove } from '@/lib/activity/detect';
import { assessManipulationRisk } from '@/lib/activity/risk';
import { classifyDisclosure, findAnnouncedStock } from '@/lib/activity/disclosures';

export const maxDuration = 60;

const HISTORY_CALENDAR_DAYS = 45; // about 30 trading days: 20-day baseline plus room for the 5-day pattern
const NEWS_LOOKBACK_DAYS = 3;
const BASELINE_DAYS = 20;
const PRICE_MOVE_DAYS = 5;

interface SignalRow {
  stock_id: number;
  trade_date: string;
  signal_type: string;
  severity: string;
  risk_level: string | null;
  value: number | null;
  baseline: number | null;
  details: Record<string, unknown>;
  article_id: string | null;
}

// Public data only: price/volume footprints for the whole market, plus CSE disclosures that hint at big buyers.
const handler = createJobRoute(
  'scan-activity',
  async () => {
    const db = getServiceClient();

    const { data: latestRow } = await db.from('price_daily').select('trade_date').order('trade_date', { ascending: false }).limit(1).maybeSingle();
    const scanDate = latestRow?.trade_date ?? todaySLT();

    const [{ data: stocks }, barsByStock, { data: announcements }, { data: recentLinks }] = await Promise.all([
      db.from('stocks').select('id, symbol, name, market_cap').eq('is_active', true),
      loadRecentBarsForAllStocks(addDays(scanDate, -HISTORY_CALENDAR_DAYS)),
      db
        .from('news_articles')
        .select('id, title, published_at')
        .eq('source', 'cse_announcement')
        .gte('published_at', addDays(scanDate, -NEWS_LOOKBACK_DAYS)),
      db
        .from('article_stock_links')
        .select('stock_id, news_articles!inner(published_at)')
        .gte('news_articles.published_at', addDays(scanDate, -NEWS_LOOKBACK_DAYS)),
    ]);
    const stockList = stocks ?? [];
    const rows: SignalRow[] = [];

    // 1. Official disclosures (any stock, not just tracked ones).
    const stocksWithNews = new Set<number>((recentLinks ?? []).map((link) => link.stock_id));
    for (const announcement of announcements ?? []) {
      const match = classifyDisclosure(announcement.title);
      if (!match) continue;
      const stock = findAnnouncedStock(announcement.title, stockList);
      if (!stock) continue;
      stocksWithNews.add(stock.id);
      rows.push({
        stock_id: stock.id,
        trade_date: announcement.published_at ? todaySLT(new Date(announcement.published_at)) : scanDate,
        signal_type: `disclosure_${match.type}`,
        severity: match.severity,
        risk_level: null,
        value: null,
        baseline: null,
        details: { label: match.label, reason: match.meaning, title: announcement.title },
        article_id: announcement.id,
      });
    }

    // 2. Price and volume footprints on the latest trading day.
    let scanned = 0;
    for (const stock of stockList) {
      const bars = barsByStock.get(stock.id);
      if (!bars || bars[bars.length - 1].trade_date !== scanDate) continue;
      scanned += 1;
      const findings = detectActivity(bars);
      if (findings.length === 0) continue;

      const priceMove5d = percentMove(bars, PRICE_MOVE_DAYS);
      const risk = assessManipulationRisk({
        marketCap: stock.market_cap === null ? null : Number(stock.market_cap),
        averageTurnover20d: averageTurnover(bars.slice(-BASELINE_DAYS - 1, -1)),
        priceMove5dPct: priceMove5d,
        hasNewsOrDisclosure: stocksWithNews.has(stock.id),
      });
      for (const finding of findings) {
        rows.push({
          stock_id: stock.id,
          trade_date: scanDate,
          signal_type: finding.type,
          severity: finding.severity,
          risk_level: risk.level,
          value: finding.value,
          baseline: finding.baseline,
          details: {
            reason: finding.reason,
            risk_reasons: risk.reasons,
            price_change_1d_pct: percentMove(bars, 1),
            price_change_5d_pct: priceMove5d,
          },
          article_id: null,
        });
      }
    }

    // Postgres refuses an upsert that touches the same key twice (e.g. two director dealings on one day).
    const uniqueRows = new Map<string, SignalRow>();
    for (const row of rows) uniqueRows.set(`${row.stock_id}|${row.trade_date}|${row.signal_type}`, row);

    if (uniqueRows.size > 0) {
      const { error } = await db.from('activity_signals').upsert(Array.from(uniqueRows.values()), { onConflict: 'stock_id,trade_date,signal_type' });
      throwIfWriteFailed(error, 'Saving activity signals');
    }
    return { processed: uniqueRows.size, note: `${scanned} stocks scanned for ${scanDate}` };
  },
  { tradingDayOnly: true },
);

export { handler as GET, handler as POST };
