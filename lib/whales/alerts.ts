// Telegram lines about the investors you follow (pure): new top-20 list changes and their director dealings.
// Facts only, with the list date, so an old move is never mistaken for news from today.
import { addDays } from '@/lib/dates';
import { findWhaleForKey, WhaleIdentity } from './match';
import { MoveKind, moveSentence } from './moves';

export interface MoveForAlert {
  stock_id: number;
  symbol: string;
  as_of: string;
  holder_key: string;
  holder_name: string;
  move: MoveKind;
  shares_before: number | null;
  shares_after: number | null;
  pct_before: number | null;
  pct_after: number | null;
  published_on: string | null;
}

// Moves from reports older than this are history (first run, or a backlog), not alerts.
export const ALERT_MAX_AGE_DAYS = 30;

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

export function moveAlertLine(move: MoveForAlert, whaleName: string): string {
  const sentence = moveSentence(
    {
      holderName: move.holder_name,
      move: move.move,
      sharesBefore: move.shares_before,
      sharesAfter: move.shares_after,
      pctBefore: move.pct_before,
      pctAfter: move.pct_after,
    },
    shortSymbol(move.symbol),
  );
  const published = move.published_on ? `, report out ${move.published_on}` : '';
  return `${whaleName}: ${sentence} (top-20 list of ${move.as_of}${published})`;
}

// One line per recent move of someone you follow; moves of everyone else are left out.
export function whaleAlertLines(moves: MoveForAlert[], whales: WhaleIdentity[], today: string): string[] {
  const oldest = addDays(today, -ALERT_MAX_AGE_DAYS);
  const lines: string[] = [];
  for (const move of moves) {
    if ((move.published_on ?? move.as_of) < oldest) continue;
    const whale = findWhaleForKey(move.holder_key, whales);
    if (whale) lines.push(moveAlertLine(move, whale.name));
  }
  return lines;
}

export const WHALES_NOTE = 'From public filings (quarterly top-20 shareholder lists, director dealings). Facts, not advice.';
