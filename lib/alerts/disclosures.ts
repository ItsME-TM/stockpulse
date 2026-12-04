// Live disclosure alerts (pure): today's CSE announcements worth hearing about straight away, during trading,
// instead of in the evening digest. Each announcement has a key so it is sent once.
import { CseAnnouncement } from '@/lib/sources/cse';
import { todaySLT } from '@/lib/dates';
import { classifyDisclosure, DisclosureType, findAnnouncedStock, NamedStock } from '@/lib/activity/disclosures';
import { findWhaleInText, WhaleIdentity } from '@/lib/whales/match';
import { IntradayAlert } from './intraday';

// Rare and important wherever they happen.
const WHOLE_MARKET_TYPES: DisclosureType[] = ['takeover', 'cse_price_query'];
// In a stock an investor you follow holds: how their stake (or the board's) changes.
const WHALE_STOCK_TYPES: DisclosureType[] = ['major_shareholding', 'director_dealing', 'takeover', 'private_placement'];

export interface DisclosureAlertInput {
  announcements: CseAnnouncement[];
  stocks: NamedStock[];
  trackedIds: Set<number>; // you hold or watch
  whaleStockIds: Map<number, string>; // stock id -> name of the investor you follow who holds it
  whales: WhaleIdentity[];
  today: string; // YYYY-MM-DD SLT
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

// The CSE row's own symbol first; the title as a fallback.
function stockFor(announcement: CseAnnouncement, stocks: NamedStock[]): NamedStock | null {
  if (announcement.symbol) {
    const symbol = announcement.symbol.toUpperCase();
    const bySymbol = stocks.find((stock) => stock.symbol.toUpperCase() === symbol);
    if (bySymbol) return bySymbol;
  }
  return findAnnouncedStock(announcement.title, stocks);
}

// Why this one reaches you, or null when it does not.
function reasonToSend(type: DisclosureType, stock: NamedStock | null, whaleName: string | null, input: DisclosureAlertInput): string | null {
  if (stock && input.trackedIds.has(stock.id)) return 'your stock';
  if (whaleName) return `names ${whaleName}, who you follow`;
  const holder = stock ? input.whaleStockIds.get(stock.id) : undefined;
  if (holder && WHALE_STOCK_TYPES.includes(type)) return `${holder} holds this stock`;
  if (WHOLE_MARKET_TYPES.includes(type)) return 'whole market';
  return null;
}

export function disclosureAlerts(input: DisclosureAlertInput): IntradayAlert[] {
  const alerts: IntradayAlert[] = [];
  const seen = new Set<string>();
  for (const announcement of input.announcements) {
    // Only today's: older ones went out already or are in the digest. No date = cannot tell, so skip.
    if (!announcement.publishedAt || todaySLT(new Date(announcement.publishedAt)) !== input.today) continue;
    const match = classifyDisclosure(announcement.title);
    if (!match) continue;

    const stock = stockFor(announcement, input.stocks);
    const whaleName = findWhaleInText(announcement.title, input.whales)?.name ?? null;
    const why = reasonToSend(match.type, stock, whaleName, input);
    if (!why) continue;

    const key = `disclosure:${announcement.url}|${announcement.title}`.slice(0, 300);
    if (seen.has(key)) continue;
    seen.add(key);
    const name = stock ? shortSymbol(stock.symbol) : (announcement.company ?? 'A company');
    alerts.push({
      key,
      message: `📢 ${name} (${why}): ${match.label}. ${match.meaning} "${announcement.title}" ${announcement.url}`,
    });
  }
  return alerts;
}
