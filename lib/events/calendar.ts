// Corporate events calendar: dividends, AGMs, rights/scrip issues. Pure.
import { CorporateEventKind } from '@/lib/sources/cse';

export interface CorporateEventRow {
  announcementId: number;
  stockId: number;
  symbol: string;
  kind: CorporateEventKind;
  announcedOn: string | null;
  xdDate: string | null;
  paymentDate: string | null;
  eventDate: string | null;
  amountPerShare: number | null;
  remarks: string | null;
  url: string | null;
}

export interface UpcomingItem {
  date: string;
  symbol: string;
  text: string;
  incomeRs: number | null; // expected cash for your shares (dividends you will receive)
  announcementId: number;
  url: string | null;
}

const ORDINARY_SHARE_SUFFIX = '.N0000';

// CSE detail replies give "MELS"; our stock list has "MELS.N0000" (voting) and sometimes "MELS.X0000" (non-voting).
export function stockIdForBase(stocks: { id: number; symbol: string }[], base: string | null): number | null {
  if (!base) return null;
  const upper = base.toUpperCase();
  const ordinary = stocks.find((stock) => stock.symbol === upper + ORDINARY_SHARE_SUFFIX);
  if (ordinary) return ordinary.id;
  return stocks.find((stock) => stock.symbol.startsWith(upper + '.'))?.id ?? null;
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function rupees(value: number): string {
  return `Rs ${value.toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;
}

function dividendWord(kind: CorporateEventKind): string {
  if (kind === 'rights') return 'rights issue';
  if (kind === 'scrip') return 'scrip dividend';
  return 'cash dividend';
}

// Dates still ahead (today included), soonest first. sharesHeld: your shares per stock, for expected dividend income.
export function upcomingEvents(events: CorporateEventRow[], today: string, sharesHeld: Map<number, number>): UpcomingItem[] {
  const items: UpcomingItem[] = [];
  for (const event of events) {
    const shares = sharesHeld.get(event.stockId) ?? 0;
    const name = shortSymbol(event.symbol);
    const perShare = event.amountPerShare;
    const income = event.kind === 'dividend' && perShare !== null && shares > 0 ? perShare * shares : null;
    const amountText = perShare !== null ? ` of Rs ${perShare} per share` : '';
    const base = { symbol: event.symbol, announcementId: event.announcementId, url: event.url };

    if (event.xdDate && event.xdDate >= today) {
      const yours = income !== null ? `; you would get about ${rupees(income)}` : '';
      const text = `${name} goes ex-dividend (XD). Own the shares before this day to get the ${dividendWord(event.kind)}${amountText}${yours}`;
      items.push({ ...base, date: event.xdDate, text, incomeRs: income });
    }
    if (event.paymentDate && event.paymentDate >= today && event.kind === 'dividend') {
      const yours = income !== null ? ` (about ${rupees(income)} for your shares)` : '';
      items.push({ ...base, date: event.paymentDate, text: `${name} pays its dividend${amountText}${yours}`, incomeRs: null });
    }
    if (event.eventDate && event.eventDate >= today && event.kind === 'agm') {
      items.push({ ...base, date: event.eventDate, text: `${name} annual general meeting`, incomeRs: null });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

// Cash dividends announced over the last 12 months x the shares you hold now: a rough yearly income figure.
export function dividendsLastYear(events: CorporateEventRow[], today: string, sharesHeld: Map<number, number>): number {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  let total = 0;
  const counted = new Set<string>(); // the "(DATES)" follow-up announcement repeats the same dividend
  for (const event of events) {
    if (event.kind !== 'dividend' || event.amountPerShare === null || !event.announcedOn || event.announcedOn < yearAgo) continue;
    const key = `${event.stockId}|${event.amountPerShare}|${event.remarks ?? ''}`;
    if (counted.has(key)) continue;
    counted.add(key);
    total += event.amountPerShare * (sharesHeld.get(event.stockId) ?? 0);
  }
  return total;
}
