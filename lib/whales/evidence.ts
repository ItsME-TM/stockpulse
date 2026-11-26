// Turns top-20 list changes into events for the evidence job (pure): "what happened next" after a big holder
// raised their stake, and after an investor on your Whales list did. Dated when the report came out, not the
// list date, so the study has no hindsight.
import { StockEvent } from '@/lib/evidence/studies';
import { findWhaleForKey, WhaleIdentity } from './match';

export interface MoveRow {
  stock_id: number;
  holder_key: string;
  move: string;
  pct_before: number | null;
  pct_after: number | null;
  published_on: string | null;
}

const MIN_RAISE_POINTS = 1; // percentage points of the company
const MIN_NEW_ENTRY_PCT = 2;

function isBigRaise(row: MoveRow): boolean {
  if (row.move === 'new') return (row.pct_after ?? 0) >= MIN_NEW_ENTRY_PCT;
  if (row.move !== 'increased' || row.pct_after === null || row.pct_before === null) return false;
  return row.pct_after - row.pct_before >= MIN_RAISE_POINTS;
}

export function moveEvents(rows: MoveRow[], whales: WhaleIdentity[]): StockEvent[] {
  const events: StockEvent[] = [];
  for (const row of rows) {
    if (!row.published_on) continue; // unknown publish date would let the study peek ahead
    if (isBigRaise(row)) events.push({ stockId: row.stock_id, date: row.published_on, kind: 'holder_raise' });
    const isBuy = row.move === 'new' || row.move === 'increased';
    if (isBuy && findWhaleForKey(row.holder_key, whales)) events.push({ stockId: row.stock_id, date: row.published_on, kind: 'whale_buy' });
  }
  return events;
}
