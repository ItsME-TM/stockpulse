// Tests for business groups built from the top-20 lists: parent links, the top company, and your exposure per group.
import { describe, expect, it } from 'vitest';
import { BigHolderRow, buildGroups, companyLabel, exposureWarning, groupExposure, GroupStock, membershipSentence, parentLinks } from '@/lib/groups/groups';
import { holderKey } from '@/lib/whales/names';
import { formatGroups } from '@/lib/telegram/format';
import { toPlainText } from '@/lib/telegram/layout';

const STOCKS: GroupStock[] = [
  { id: 1, symbol: 'HOLD.N0000', name: 'BIG HOLDINGS PLC' },
  { id: 2, symbol: 'LEIS.N0000', name: 'BIG LEISURE PLC' },
  { id: 3, symbol: 'HOTL.N0000', name: 'SEASIDE HOTELS PLC' },
  { id: 4, symbol: 'HOTL.X0000', name: 'SEASIDE HOTELS PLC' }, // non-voting share
  { id: 5, symbol: 'SOLO.N0000', name: 'SOLO TEA PLC' },
  { id: 6, symbol: 'BANK.N0000', name: 'CITY BANK PLC' },
];

function row(stockId: number, holderName: string, pct: number, asOf = '2026-09-30'): BigHolderRow {
  return { stockId, asOf, holderKey: holderKey(holderName), pct };
}

const ROWS = [
  row(2, 'Big Holdings PLC', 60), // leisure held by holdings
  row(3, 'Big Leisure PLC', 51.2), // hotels held by leisure
  row(3, 'Mr. A.B. Perera', 25), // a person: not a group link
  row(5, 'City Bank PLC/Mr. X', 30), // margin account: the owner is a person
  row(6, 'Employees Provident Fund', 9),
];

describe('parentLinks', () => {
  it('links a company to the listed company holding 20% or more', () => {
    const links = parentLinks(STOCKS, ROWS);
    expect(links.get(2)).toMatchObject({ parentId: 1, pct: 60 });
    expect(links.get(3)).toMatchObject({ parentId: 2, pct: 51.2 });
    expect(links.has(5)).toBe(false);
    expect(links.has(6)).toBe(false);
  });

  it('uses only the newest list', () => {
    const rows = [row(2, 'Big Holdings PLC', 60, '2026-06-30'), row(2, 'Big Holdings PLC', 12, '2026-09-30')];
    expect(parentLinks(STOCKS, rows).has(2)).toBe(false);
  });
});

describe('buildGroups', () => {
  const groups = buildGroups(STOCKS, ROWS);

  it('follows the chain to the top company', () => {
    expect(groups.get(3)).toMatchObject({ groupId: 1, groupName: 'Big Holdings', parent: { parentId: 2 } });
    expect(groups.get(1)).toMatchObject({ groupId: 1, parent: null });
  });

  it('puts non-voting shares in their company group', () => {
    expect(groups.get(4)?.groupId).toBe(1);
  });

  it('leaves companies on their own out', () => {
    expect(groups.has(5)).toBe(false);
  });

  it('survives a loop in the data', () => {
    const loop = [row(1, 'Big Leisure PLC', 30), row(2, 'Big Holdings PLC', 60)];
    expect(buildGroups(STOCKS, loop).size).toBeGreaterThan(0);
  });
});

describe('groupExposure', () => {
  const groups = buildGroups(STOCKS, ROWS);

  it('adds up your stocks per group and warns from 25%', () => {
    const exposures = groupExposure(
      [
        { stockId: 2, symbol: 'LEIS.N0000', valueRs: 300_000 },
        { stockId: 3, symbol: 'HOTL.N0000', valueRs: 200_000 },
        { stockId: 5, symbol: 'SOLO.N0000', valueRs: 500_000 },
      ],
      groups,
    );
    expect(exposures).toHaveLength(1);
    expect(exposures[0]).toMatchObject({ groupName: 'Big Holdings', valueRs: 500_000, weightPct: 50 });
    expect(exposureWarning(exposures[0])).toContain('2 of your stocks');
  });

  it('ignores a group where you hold one company', () => {
    expect(groupExposure([{ stockId: 2, symbol: 'LEIS.N0000', valueRs: 1 }], groups)).toEqual([]);
  });
});

describe('wording', () => {
  it('labels companies and memberships', () => {
    expect(companyLabel('JOHN KEELLS HOLDINGS PLC')).toBe('John Keells Holdings');
    const groups = buildGroups(STOCKS, ROWS);
    expect(membershipSentence(groups.get(3)!, 'LEIS.N0000')).toBe('Part of the Big Holdings group: LEIS holds 51.2% (top-20 list of 2026-09-30).');
    expect(membershipSentence(groups.get(1)!, null)).toBe('Top company of the Big Holdings group.');
  });
});

describe('Telegram /groups', () => {
  it('marks groups at 25% or more', () => {
    const text = toPlainText(formatGroups([{ groupId: 1, groupName: 'Big Holdings', symbols: ['LEIS.N0000', 'HOTL.N0000'], valueRs: 500_000, weightPct: 50 }], 3));
    expect(text).toContain('⚠️ Big Holdings group: 50.0%');
    expect(text).toContain('   LEIS, HOTL');
  });

  it('says so when no stocks share a group', () => {
    expect(formatGroups([], 2)).toContain('None of your stocks');
  });
});
