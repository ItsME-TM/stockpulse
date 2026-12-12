// Dividends you actually received (recorded as "dividend" transactions), month by month for the last 12 months. Pure.

export interface ReceivedMonth {
  month: string; // YYYY-MM
  amountRs: number; // after tax, as recorded
}

export const RECEIVED_MONTHS = 12;

function monthKey(index: number): string {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

// rows: dividend transactions (trade_date YYYY-MM-DD, amount Rs). today: YYYY-MM-DD. Oldest month first, this month last.
export function receivedByMonth(rows: { trade_date: string; amount: number | null }[], today: string, months = RECEIVED_MONTHS): ReceivedMonth[] {
  const current = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  const keys = Array.from({ length: months }, (_, offset) => monthKey(current - months + 1 + offset));
  const totals = new Map(keys.map((key) => [key, 0]));
  for (const row of rows) {
    const key = row.trade_date.slice(0, 7);
    if (totals.has(key) && row.amount !== null) totals.set(key, (totals.get(key) ?? 0) + Number(row.amount));
  }
  return keys.map((key) => ({ month: key, amountRs: totals.get(key) ?? 0 }));
}

// First day of the oldest month shown, for the query.
export function receivedSince(today: string, months = RECEIVED_MONTHS): string {
  const current = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  return `${monthKey(current - months + 1)}-01`;
}
