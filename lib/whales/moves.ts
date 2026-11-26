// What changed between two top-20 lists of the same company (pure).
// "left" means the holder is no longer in the top 20; they may still own shares, just fewer than the 20th holder.

export type MoveKind = 'new' | 'increased' | 'cut' | 'left';

export interface ListEntry {
  holder_key: string;
  holder_name: string;
  shares: number;
  pct: number | null;
}

export interface HolderMove {
  holderKey: string;
  holderName: string;
  move: MoveKind;
  sharesBefore: number | null;
  sharesAfter: number | null;
  pctBefore: number | null;
  pctAfter: number | null;
}

interface CombinedHolding {
  name: string;
  shares: number;
  pct: number | null;
}

// One investor can appear twice (own account + a margin account): add those rows together.
function combineByHolder(list: ListEntry[]): Map<string, CombinedHolding> {
  const combined = new Map<string, CombinedHolding>();
  for (const entry of list) {
    const existing = combined.get(entry.holder_key);
    if (!existing) {
      combined.set(entry.holder_key, { name: entry.holder_name, shares: entry.shares, pct: entry.pct });
      continue;
    }
    existing.shares += entry.shares;
    existing.pct = existing.pct === null || entry.pct === null ? null : existing.pct + entry.pct;
  }
  return combined;
}

export function diffLists(previous: ListEntry[], current: ListEntry[]): HolderMove[] {
  const before = combineByHolder(previous);
  const after = combineByHolder(current);
  const moves: HolderMove[] = [];

  for (const [key, now] of after) {
    const then = before.get(key);
    if (!then) {
      moves.push({ holderKey: key, holderName: now.name, move: 'new', sharesBefore: null, sharesAfter: now.shares, pctBefore: null, pctAfter: now.pct });
      continue;
    }
    if (now.shares === then.shares) continue;
    const move: MoveKind = now.shares > then.shares ? 'increased' : 'cut';
    moves.push({ holderKey: key, holderName: now.name, move, sharesBefore: then.shares, sharesAfter: now.shares, pctBefore: then.pct, pctAfter: now.pct });
  }

  for (const [key, then] of before) {
    if (after.has(key)) continue;
    moves.push({ holderKey: key, holderName: then.name, move: 'left', sharesBefore: then.shares, sharesAfter: null, pctBefore: then.pct, pctAfter: null });
  }
  return moves;
}

const MOVE_WORDS: Record<MoveKind, string> = {
  new: 'entered the top 20',
  increased: 'raised their holding',
  cut: 'reduced their holding',
  left: 'is no longer in the top 20',
};

function formatShares(shares: number): string {
  return Math.round(shares).toLocaleString('en-US');
}

function formatPct(pct: number | null): string {
  return pct === null ? '' : ` (${pct.toFixed(2)}%)`;
}

// Plain fact sentence, e.g. "Vallibel One raised their holding in ABC: 10,000,000 (5.00%) -> 12,000,000 (6.00%)".
export function moveSentence(move: Pick<HolderMove, 'holderName' | 'move' | 'sharesBefore' | 'sharesAfter' | 'pctBefore' | 'pctAfter'>, symbol: string): string {
  const head = `${move.holderName} ${MOVE_WORDS[move.move]} in ${symbol}`;
  if (move.move === 'new') return `${head}: ${formatShares(move.sharesAfter ?? 0)} shares${formatPct(move.pctAfter)}`;
  if (move.move === 'left') return `${head} (had ${formatShares(move.sharesBefore ?? 0)} shares${formatPct(move.pctBefore)})`;
  return `${head}: ${formatShares(move.sharesBefore ?? 0)}${formatPct(move.pctBefore)} -> ${formatShares(move.sharesAfter ?? 0)}${formatPct(move.pctAfter)}`;
}

export function moveLabel(move: MoveKind): string {
  return MOVE_WORDS[move];
}
