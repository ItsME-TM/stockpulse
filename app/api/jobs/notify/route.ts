import { createJobRoute } from '@/lib/jobs/runner';
import { getServiceClient } from '@/lib/db/server';
import { todaySLT } from '@/lib/dates';
import { sendTelegram, telegramConfigured } from '@/lib/notify/telegram';

const DISCLAIMER = 'AI-generated research aid, not financial advice. Do your own checking.';
const MAX_ITEMS = 25;

// ?mode=morning : market brief only. Default (evening): signals and what changed vs the previous analysis.
const handler = createJobRoute('notify', async (request) => {
  const db = getServiceClient();
  const today = todaySLT();
  const isMorning = request.nextUrl.searchParams.get('mode') === 'morning';

  const { data: brief } = await db.from('market_brief').select('headline, summary, mood').eq('brief_date', today).maybeSingle();
  const lines: string[] = [isMorning ? `StockPulse LK morning brief ${today}` : `StockPulse LK evening digest ${today}`];
  if (brief) lines.push('', `Market: ${brief.mood?.toUpperCase()} - ${brief.headline}`, brief.summary ?? '');

  if (!isMorning) {
    const { data: holdings } = await db.from('holdings').select('stock_id');
    const heldIds = Array.from(new Set((holdings ?? []).map((row) => row.stock_id)));
    if (heldIds.length > 0) {
      const { data: analyses } = await db
        .from('stock_analysis')
        .select('stock_id, signal, confidence, analysis_date, stocks(symbol)')
        .in('stock_id', heldIds)
        .order('analysis_date', { ascending: false })
        .limit(heldIds.length * 2);

      const byStock = new Map<number, any[]>();
      for (const row of (analyses ?? []) as any[]) byStock.set(row.stock_id, [...(byStock.get(row.stock_id) ?? []), row]);

      lines.push('', 'Your holdings:');
      let count = 0;
      for (const [, rows] of byStock) {
        if (count++ >= MAX_ITEMS) break;
        const [latest, previous] = rows;
        const symbol = Array.isArray(latest.stocks) ? latest.stocks[0]?.symbol : latest.stocks?.symbol;
        const changed = previous && previous.signal !== latest.signal ? ` (was ${previous.signal})` : '';
        lines.push(`${changed ? '!! ' : ''}${symbol}: ${latest.signal} ${Math.round(Number(latest.confidence) * 100)}%${changed}`);
      }
    }
  }
  lines.push('', DISCLAIMER);

  if (!telegramConfigured()) return { processed: 0, note: 'Telegram not configured; digest not sent' };
  await sendTelegram(lines.join('\n'));
  return { processed: 1 };
});

export { handler as GET, handler as POST };
