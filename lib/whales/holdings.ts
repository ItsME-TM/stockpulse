// A tracked investor's holdings, worked out from the top-20 lists they appear in (pure).

export interface SnapshotRow {
  stock_id: number;
  symbol: string;
  as_of: string;
  holder_name: string;
  shares: number;
  pct: number | null;
}

export interface WhaleHolding {
  stockId: number;
  symbol: string;
  asOf: string; // newest list they appear in
  shares: number;
  pct: number | null;
  sharesBefore: number | null; // in the list before that; 0 = was not in the top 20, null = no earlier list on file
  pctBefore: number | null;
  inLatestList: boolean; // false = a newer list exists and they are not in its top 20
  latestListDate: string;
  names: string[]; // how the filings wrote the accounts ("Seylan Bank PLC/Mr. W.D.D. Perera" ...)
}

interface Totals {
  shares: number;
  pct: number | null;
  names: string[];
}

// Several accounts of the same investor in one list are added together.
function totalsOn(rows: SnapshotRow[], asOf: string): Totals | null {
  const onDate = rows.filter((row) => row.as_of === asOf);
  if (onDate.length === 0) return null;
  let shares = 0;
  let pct: number | null = 0;
  for (const row of onDate) {
    shares += row.shares;
    pct = pct === null || row.pct === null ? null : pct + row.pct;
  }
  return { shares, pct, names: Array.from(new Set(onDate.map((row) => row.holder_name))) };
}

// rows: one investor's rows (any stock, any date). listDates: every list date on file per stock, newest first.
export function buildHoldings(rows: SnapshotRow[], listDates: Map<number, string[]>): WhaleHolding[] {
  const byStock = new Map<number, SnapshotRow[]>();
  for (const row of rows) {
    const list = byStock.get(row.stock_id) ?? [];
    list.push(row);
    byStock.set(row.stock_id, list);
  }

  const holdings: WhaleHolding[] = [];
  for (const [stockId, stockRows] of byStock) {
    const ownDates = Array.from(new Set(stockRows.map((row) => row.as_of))).sort().reverse();
    const dates = listDates.get(stockId) ?? ownDates;
    const newestOwnDate = ownDates[0];
    const now = totalsOn(stockRows, newestOwnDate);
    if (!now) continue;

    const previousDate = dates[dates.indexOf(newestOwnDate) + 1];
    const before = previousDate ? totalsOn(stockRows, previousDate) : null;
    let sharesBefore: number | null = null;
    if (previousDate) sharesBefore = before ? before.shares : 0;

    holdings.push({
      stockId,
      symbol: stockRows[0].symbol,
      asOf: newestOwnDate,
      shares: now.shares,
      pct: now.pct,
      sharesBefore,
      pctBefore: before ? before.pct : null,
      inLatestList: (dates[0] ?? newestOwnDate) === newestOwnDate,
      latestListDate: dates[0] ?? newestOwnDate,
      names: now.names,
    });
  }

  // Current holdings first, biggest stake first.
  return holdings.sort((a, b) => Number(b.inLatestList) - Number(a.inLatestList) || (b.pct ?? 0) - (a.pct ?? 0));
}

// "+2,000,000", "-500,000", "new in the top 20", "no change", or "" when there is nothing to compare with.
export function changeText(holding: Pick<WhaleHolding, 'shares' | 'sharesBefore'>): string {
  if (holding.sharesBefore === null) return '';
  if (holding.sharesBefore === 0) return 'new in the top 20';
  const change = holding.shares - holding.sharesBefore;
  if (change === 0) return 'no change';
  const sign = change > 0 ? '+' : '-';
  return `${sign}${Math.abs(change).toLocaleString('en-US')}`;
}
