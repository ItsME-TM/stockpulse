// Connections between CSE companies (pure): a Sri Lankan take on a relationship map, from facts only.
// Same business group (20%+ holdings), the same names on two boards, the same big owner in both top-20 lists,
// sector peers of a similar size, and stocks whose prices moved together over the last year.
// On the CSE a few groups own much of the market, so connected stocks often move, and suffer, together.
import { formatNumber, formatRupeesShort } from '@/lib/db/queries';
import { GroupMembership } from '@/lib/groups/groups';
import { isReliableKey } from './directors';
import { Correlated } from './correlation';
import { blocks, bold, bullet, note, section, title } from '@/lib/telegram/layout';

export type LinkKind = 'group' | 'directors' | 'owners' | 'peers' | 'moves';

export const KIND_ORDER: LinkKind[] = ['group', 'directors', 'owners', 'peers', 'moves'];
export const KIND_LABELS: Record<LinkKind, string> = {
  group: 'Same business group',
  directors: 'Shared directors',
  owners: 'Shared big owners',
  peers: 'Sector peers',
  moves: 'Moves together',
};

export const BIG_OWNER_PCT = 5; // a holder this size in both companies' top-20 lists links them
const WIDESPREAD_OWNER_COMPANIES = 8; // a holder that big in more companies than this is a fund (EPF ...), not a link
const MAX_LINKS_PER_KIND = 8;
const PEERS_SHOWN = 5;
const MOVES_SHOWN = 5;
export const HOLDING_LINK_CORRELATION = 0.6; // the Risk page only calls price moves a link above this
const STRONG_KINDS: LinkKind[] = ['group', 'directors', 'owners']; // real ties, used for knock-on alerts
const SUBSIDIARY_STRENGTH = 2; // parent 3, subsidiaries 2-3 by stake, the rest of the group 1

export interface ConnectionStock {
  id: number;
  symbol: string;
  name: string;
  sector: string | null;
  marketCap: number | null;
}

export interface DirectorRow {
  stockId: number;
  key: string;
  name: string;
}

export interface OwnerRow {
  stockId: number;
  holderKey: string;
  holderName: string;
  pct: number;
}

export interface ConnectionInputs {
  stocks: ConnectionStock[];
  groups: Map<number, GroupMembership>;
  directors: DirectorRow[];
  owners: OwnerRow[]; // newest top-20 list per stock, holders of BIG_OWNER_PCT or more
  correlations: Map<number, Correlated[]>;
}

export interface Link {
  stockId: number;
  symbol: string;
  name: string;
  kind: LinkKind;
  reason: string;
  short: string; // a few words for the map: "parent 52%", "2 names", "r 0.72"
  strength: number; // for sorting within a kind
}

export interface LinkGroup {
  kind: LinkKind;
  label: string;
  links: Link[];
}

function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

function strongestFirst(links: Link[], limit: number): Link[] {
  return [...links].sort((a, b) => b.strength - a.strength || a.symbol.localeCompare(b.symbol)).slice(0, limit);
}

function groupLinks(stockId: number, inputs: ConnectionInputs, byId: Map<number, ConnectionStock>): Link[] {
  const own = inputs.groups.get(stockId);
  if (!own) return [];
  const links: Link[] = [];
  for (const [otherId, membership] of inputs.groups) {
    const other = byId.get(otherId);
    if (otherId === stockId || membership.groupId !== own.groupId || !other) continue;
    let reason = `Same group (${own.groupName})`;
    let short = 'same group';
    let strength = 1;
    if (own.parent?.parentId === otherId) {
      reason = `Parent: holds ${formatNumber(own.parent.pct, 1)}% of this company`;
      short = `parent ${formatNumber(own.parent.pct, 0)}%`;
      strength = SUBSIDIARY_STRENGTH + 1;
    } else if (membership.parent?.parentId === stockId) {
      reason = `Subsidiary: this company holds ${formatNumber(membership.parent.pct, 1)}%`;
      short = `subsidiary ${formatNumber(membership.parent.pct, 0)}%`;
      strength = SUBSIDIARY_STRENGTH + membership.parent.pct / 100; // biggest stakes first
    }
    links.push({ stockId: otherId, symbol: other.symbol, name: other.name, kind: 'group', reason, short, strength });
  }
  return strongestFirst(links, MAX_LINKS_PER_KIND);
}

function directorLinks(stockId: number, inputs: ConnectionInputs, byId: Map<number, ConnectionStock>): Link[] {
  const ownKeys = new Set(inputs.directors.filter((row) => row.stockId === stockId && isReliableKey(row.key)).map((row) => row.key));
  if (ownKeys.size === 0) return [];
  const sharedByStock = new Map<number, string[]>();
  for (const row of inputs.directors) {
    if (row.stockId === stockId || !ownKeys.has(row.key)) continue;
    const names = sharedByStock.get(row.stockId) ?? [];
    if (!names.includes(row.name)) names.push(row.name);
    sharedByStock.set(row.stockId, names);
  }
  const links: Link[] = [];
  for (const [otherId, names] of sharedByStock) {
    const other = byId.get(otherId);
    if (!other) continue;
    const count = names.length === 1 ? '1 name' : `${names.length} names`;
    links.push({ stockId: otherId, symbol: other.symbol, name: other.name, kind: 'directors', reason: `${count} on both boards: ${names.join(', ')}`, short: count, strength: names.length });
  }
  return strongestFirst(links, MAX_LINKS_PER_KIND);
}

function ownerLinks(stockId: number, inputs: ConnectionInputs, byId: Map<number, ConnectionStock>): Link[] {
  const companiesPerHolder = new Map<string, number>();
  for (const row of inputs.owners) companiesPerHolder.set(row.holderKey, (companiesPerHolder.get(row.holderKey) ?? 0) + 1);
  const isLink = (holderKey: string) => (companiesPerHolder.get(holderKey) ?? 0) <= WIDESPREAD_OWNER_COMPANIES;

  const own = new Map(inputs.owners.filter((row) => row.stockId === stockId && isLink(row.holderKey)).map((row) => [row.holderKey, row]));
  if (own.size === 0) return [];
  const shared = new Map<number, { texts: string[]; owners: string[]; strength: number }>();
  for (const row of inputs.owners) {
    const mine = own.get(row.holderKey);
    if (row.stockId === stockId || !mine) continue;
    const entry = shared.get(row.stockId) ?? { texts: [], owners: [], strength: 0 };
    entry.owners.push(mine.holderName);
    entry.texts.push(`${mine.holderName} (${formatNumber(mine.pct, 1)}% here, ${formatNumber(row.pct, 1)}% there)`);
    entry.strength += Math.min(mine.pct, row.pct);
    shared.set(row.stockId, entry);
  }
  const links: Link[] = [];
  for (const [otherId, entry] of shared) {
    const other = byId.get(otherId);
    if (!other) continue;
    const short = entry.owners.length === 1 ? entry.owners[0] : `${entry.owners.length} owners`;
    links.push({ stockId: otherId, symbol: other.symbol, name: other.name, kind: 'owners', reason: `Same big owner: ${entry.texts.join('; ')}`, short, strength: entry.strength });
  }
  return strongestFirst(links, MAX_LINKS_PER_KIND);
}

// Same sector, closest in market value.
function peerLinks(stock: ConnectionStock, inputs: ConnectionInputs): Link[] {
  if (!stock.sector || stock.sector === 'Unknown' || !stock.marketCap) return [];
  const size = stock.marketCap;
  return inputs.stocks
    .filter((other) => other.id !== stock.id && other.sector === stock.sector && other.marketCap !== null && other.marketCap > 0)
    .map((other) => ({ other, distance: Math.abs(Math.log((other.marketCap as number) / size)) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, PEERS_SHOWN)
    .map(({ other, distance }) => ({
      stockId: other.id,
      symbol: other.symbol,
      name: other.name,
      kind: 'peers' as const,
      reason: `${stock.sector}, market value ${formatRupeesShort(other.marketCap as number)}`,
      short: formatRupeesShort(other.marketCap as number),
      strength: -distance,
    }));
}

function moveLinks(stockId: number, inputs: ConnectionInputs, byId: Map<number, ConnectionStock>, minCorrelation = 0): Link[] {
  return (inputs.correlations.get(stockId) ?? [])
    .filter((entry) => entry.correlation >= minCorrelation && byId.has(entry.stockId))
    .slice(0, MOVES_SHOWN)
    .map((entry) => {
      const other = byId.get(entry.stockId) as ConnectionStock;
      return {
        stockId: other.id,
        symbol: other.symbol,
        name: other.name,
        kind: 'moves' as const,
        reason: `Prices moved together over the last year (correlation ${formatNumber(entry.correlation, 2)})`,
        short: `r ${formatNumber(entry.correlation, 2)}`,
        strength: entry.correlation,
      };
    });
}

// Every kind of link for one stock; kinds with nothing are left out.
export function connectionsFor(stockId: number, inputs: ConnectionInputs): LinkGroup[] {
  const byId = new Map(inputs.stocks.map((stock) => [stock.id, stock]));
  const stock = byId.get(stockId);
  if (!stock) return [];
  const linksByKind: Record<LinkKind, Link[]> = {
    group: groupLinks(stockId, inputs, byId),
    directors: directorLinks(stockId, inputs, byId),
    owners: ownerLinks(stockId, inputs, byId),
    peers: peerLinks(stock, inputs),
    moves: moveLinks(stockId, inputs, byId),
  };
  return KIND_ORDER.filter((kind) => linksByKind[kind].length > 0).map((kind) => ({ kind, label: KIND_LABELS[kind], links: linksByKind[kind] }));
}

// ---- Your holdings ----

export interface HoldingForLinks {
  stockId: number;
  symbol: string;
  weightPct: number;
}

export interface HoldingLink {
  first: string;
  second: string;
  combinedWeightPct: number;
  reasons: string[];
}

// Pairs of your holdings that are tied together (group, boards, owners, or prices that moved closely together):
// diversification that is smaller than it looks. Biggest combined weight first.
export function holdingLinks(holdings: HoldingForLinks[], inputs: ConnectionInputs): HoldingLink[] {
  const byId = new Map(inputs.stocks.map((stock) => [stock.id, stock]));
  const pairs: HoldingLink[] = [];
  for (let first = 0; first < holdings.length; first++) {
    const a = holdings[first];
    const links = [
      ...groupLinks(a.stockId, inputs, byId),
      ...directorLinks(a.stockId, inputs, byId),
      ...ownerLinks(a.stockId, inputs, byId),
      ...moveLinks(a.stockId, inputs, byId, HOLDING_LINK_CORRELATION),
    ];
    for (let second = first + 1; second < holdings.length; second++) {
      const b = holdings[second];
      const reasons = links.filter((link) => link.stockId === b.stockId).map((link) => `${KIND_LABELS[link.kind]}: ${link.reason}`);
      if (reasons.length === 0) continue;
      pairs.push({ first: a.symbol, second: b.symbol, combinedWeightPct: a.weightPct + b.weightPct, reasons });
    }
  }
  return pairs.sort((x, y) => y.combinedWeightPct - x.combinedWeightPct);
}

// ---- Knock-on news ----

export interface StockEvent {
  stockId: number;
  text: string; // "down 6.2% today", "director bought Rs 12 mn"
}

const MAX_EVENT_LINES = 6;
const TIE_PHRASES: Partial<Record<LinkKind, string>> = {
  group: 'same group as',
  directors: 'shares directors with',
  owners: 'same big owner as',
};

// Events at companies you don't hold, that are tied (group / boards / owners) to ones you do.
// "HAYC (same group as your DIPD): down 6.2% today."
export function connectedEventLines(heldIds: number[], events: StockEvent[], inputs: ConnectionInputs): string[] {
  const held = new Set(heldIds);
  const byId = new Map(inputs.stocks.map((stock) => [stock.id, stock]));
  const lines: string[] = [];
  for (const heldId of heldIds) {
    const heldStock = byId.get(heldId);
    if (!heldStock) continue;
    const ties = connectionsFor(heldId, inputs)
      .filter((group) => STRONG_KINDS.includes(group.kind))
      .flatMap((group) => group.links);
    for (const event of events) {
      if (held.has(event.stockId)) continue;
      const tie = ties.find((link) => link.stockId === event.stockId);
      if (!tie) continue;
      lines.push(`${shortSymbol(tie.symbol)} (${TIE_PHRASES[tie.kind] ?? 'linked to'} your ${shortSymbol(heldStock.symbol)}): ${event.text}`);
    }
  }
  return Array.from(new Set(lines)).slice(0, MAX_EVENT_LINES);
}

// The /links SYMBOL reply.
export function formatConnections(symbol: string, groups: LinkGroup[]): string {
  const heading = title('🔗', `${shortSymbol(symbol)}: connections`);
  if (groups.length === 0) return blocks(heading, 'No links on file yet (boards are read by the sector sync; group and owner links need the top-20 lists).');
  return blocks(
    heading,
    ...groups.map((group) => [section(`${group.label}:`), ...group.links.slice(0, PEERS_SHOWN).map((link) => bullet(`${bold(shortSymbol(link.symbol))}: ${link.reason}`))].join('\n')),
    note('From public filings and prices. "Shared directors" means the same initials and surname on both boards.'),
  );
}
