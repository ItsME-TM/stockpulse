// Business groups (pure), built from the public top-20 shareholder lists: when a listed company holds 20% or more of
// another listed company, they are in the same group. Following the chain up gives the top company of the group
// (e.g. a hotel company held by a leisure company held by the group holding company).
// CSE stocks in one group tend to move together, so owning several of them is less spread out than it looks.
import { nameKey } from '@/lib/whales/names';

export const GROUP_HOLDING_PCT = 20; // "significant influence" in accounting terms
const MAX_CHAIN = 6; // group trees on the CSE are a few levels deep; stops loops in bad data
const VOTING_SUFFIX = '.N0000';
export const GROUP_WARNING_PCT = 25;

export interface GroupStock {
  id: number;
  symbol: string;
  name: string;
}

export interface BigHolderRow {
  stockId: number;
  asOf: string;
  holderKey: string;
  pct: number | null;
}

export interface ParentLink {
  parentId: number;
  pct: number;
  asOf: string;
}

export interface GroupMembership {
  groupId: number; // the top company's stock id
  groupName: string; // "John Keells Holdings"
  parent: ParentLink | null; // the direct holder (null for the top company itself)
}

// "JOHN KEELLS HOLDINGS PLC" -> "John Keells Holdings"
export function companyLabel(name: string): string {
  const withoutPlc = name.replace(/\s+(PLC|LIMITED|LTD\.?)\s*$/i, '').trim();
  return withoutPlc
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

// Company name key -> its voting share (a company can have voting and non-voting shares with the same name).
function companiesByKey(stocks: GroupStock[]): Map<string, GroupStock> {
  const byKey = new Map<string, GroupStock>();
  for (const stock of stocks) {
    const key = nameKey(stock.name);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing || (stock.symbol.endsWith(VOTING_SUFFIX) && !existing.symbol.endsWith(VOTING_SUFFIX))) byKey.set(key, stock);
  }
  return byKey;
}

// Each stock's newest list only: an old list could show a stake that has since been sold.
function newestRows(rows: BigHolderRow[]): BigHolderRow[] {
  const newestDate = new Map<number, string>();
  for (const row of rows) {
    const current = newestDate.get(row.stockId);
    if (!current || row.asOf > current) newestDate.set(row.stockId, row.asOf);
  }
  return rows.filter((row) => row.asOf === newestDate.get(row.stockId));
}

// For each stock: the listed company holding the biggest stake of 20% or more, if any.
export function parentLinks(stocks: GroupStock[], rows: BigHolderRow[]): Map<number, ParentLink> {
  const byKey = companiesByKey(stocks);
  const names = new Map<number, string>(stocks.map((stock) => [stock.id, nameKey(stock.name)]));
  const links = new Map<number, ParentLink>();
  for (const row of newestRows(rows)) {
    if (row.pct === null || row.pct < GROUP_HOLDING_PCT) continue;
    const parent = byKey.get(row.holderKey);
    if (!parent || nameKey(parent.name) === names.get(row.stockId)) continue; // not a listed company, or the company itself
    const current = links.get(row.stockId);
    if (!current || row.pct > current.pct) links.set(row.stockId, { parentId: parent.id, pct: row.pct, asOf: row.asOf });
  }
  return links;
}

// Walks up the holders. Two companies holding each other (a loop) get the same top: the lowest id in the loop,
// so every company in it lands in one group.
function topOf(stockId: number, links: Map<number, ParentLink>): number {
  const path = [stockId];
  for (let step = 0; step < MAX_CHAIN; step++) {
    const link = links.get(path[path.length - 1]);
    if (!link) break;
    const loopStart = path.indexOf(link.parentId);
    if (loopStart >= 0) return Math.min(...path.slice(loopStart));
    path.push(link.parentId);
  }
  return path[path.length - 1];
}

// Every stock that is in a group of two or more listed companies. Non-voting shares join their company's group.
export function buildGroups(stocks: GroupStock[], rows: BigHolderRow[]): Map<number, GroupMembership> {
  const links = parentLinks(stocks, rows);
  const byKey = companiesByKey(stocks);
  const stockById = new Map<number, GroupStock>(stocks.map((stock) => [stock.id, stock]));

  // A non-voting share takes its voting share's place in the tree.
  const companyOf = (stock: GroupStock) => byKey.get(nameKey(stock.name)) ?? stock;

  const topByStock = new Map<number, number>();
  const membersByTop = new Map<number, Set<number>>();
  for (const stock of stocks) {
    const company = companyOf(stock);
    const top = topOf(company.id, links);
    topByStock.set(stock.id, top);
    const members = membersByTop.get(top) ?? new Set<number>();
    members.add(company.id);
    membersByTop.set(top, members);
  }

  const groups = new Map<number, GroupMembership>();
  for (const stock of stocks) {
    const top = topByStock.get(stock.id) as number;
    if ((membersByTop.get(top)?.size ?? 0) < 2) continue; // a company on its own is not a group
    const topStock = stockById.get(top);
    groups.set(stock.id, {
      groupId: top,
      groupName: topStock ? companyLabel(topStock.name) : 'Unknown',
      parent: links.get(companyOf(stock).id) ?? null,
    });
  }
  return groups;
}

export interface GroupPosition {
  stockId: number;
  symbol: string;
  valueRs: number;
}

export interface GroupExposure {
  groupId: number;
  groupName: string;
  symbols: string[];
  valueRs: number;
  weightPct: number;
}

// Your money per group, biggest first. Only groups where you hold two or more of its companies.
export function groupExposure(positions: GroupPosition[], groups: Map<number, GroupMembership>): GroupExposure[] {
  const total = positions.reduce((sum, position) => sum + position.valueRs, 0);
  if (total <= 0) return [];
  const byGroup = new Map<number, GroupExposure>();
  for (const position of positions) {
    const membership = groups.get(position.stockId);
    if (!membership) continue;
    const exposure = byGroup.get(membership.groupId) ?? { groupId: membership.groupId, groupName: membership.groupName, symbols: [], valueRs: 0, weightPct: 0 };
    exposure.symbols.push(position.symbol);
    exposure.valueRs += position.valueRs;
    byGroup.set(membership.groupId, exposure);
  }
  return Array.from(byGroup.values())
    .filter((exposure) => exposure.symbols.length >= 2)
    .map((exposure) => ({ ...exposure, weightPct: (exposure.valueRs / total) * 100 }))
    .sort((a, b) => b.valueRs - a.valueRs);
}

export function exposureWarning(exposure: GroupExposure): string | null {
  if (exposure.weightPct < GROUP_WARNING_PCT) return null;
  return (
    `${exposure.symbols.length} of your stocks (${exposure.symbols.join(', ')}) are in the ${exposure.groupName} group: ` +
    `${exposure.weightPct.toFixed(0)}% of your shares. Companies in one group tend to rise and fall together.`
  );
}

// "Part of the John Keells Holdings group: JKH holds 51.2% (list of 2026-09-30)."
export function membershipSentence(membership: GroupMembership, parentSymbol: string | null): string {
  if (!membership.parent) return `Top company of the ${membership.groupName} group.`;
  const holder = parentSymbol ? parentSymbol.split('.')[0] : 'its parent';
  return `Part of the ${membership.groupName} group: ${holder} holds ${membership.parent.pct.toFixed(1)}% (top-20 list of ${membership.parent.asOf}).`;
}
