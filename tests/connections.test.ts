// Tests: company connections (directors from the CSE profile, correlation, links, holding pairs, knock-on lines).
import { describe, expect, it } from 'vitest';
import { isReliableKey, parseDirector } from '@/lib/connections/directors';
import { companyProfileFromReply } from '@/lib/sources/cse';
import { correlation, topCorrelations } from '@/lib/connections/correlation';
import { ConnectionInputs, connectedEventLines, connectionsFor, formatConnections, holdingLinks } from '@/lib/connections/connections';
import { GroupMembership } from '@/lib/groups/groups';
import { StockSeries } from '@/lib/backtest/engine';
import { addDays } from '@/lib/dates';
import { buildDigestBlocks } from '@/lib/notify/digest';
import { COMMANDS } from '@/lib/telegram/commands';

describe('directors from the CSE profile', () => {
  it('splits initials, role and surname and builds a key that ignores dots and spaces', () => {
    expect(parseDirector(3784, 'S.C.(Executive Director)', 'Ganegoda')).toEqual({ cseId: 3784, name: 'S.C. Ganegoda', role: 'Executive Director', key: 'SC GANEGODA' });
    expect(parseDirector(1, 'K D G (Non Executive Director) ', 'Gunaratne')?.key).toBe(parseDirector(2, 'K.D.G. (Non-Executive Director)', 'Gunaratne')?.key);
    expect(parseDirector(5824, 'M.', 'Pandithage', 'Executive Chairman / CEO')?.role).toBe('Executive Chairman / CEO');
    expect(parseDirector(1, 'A.', '  ')).toBeNull();
  });

  it('only trusts specific names: two initials, or three for common surnames', () => {
    expect(isReliableKey('SC GANEGODA')).toBe(true);
    expect(isReliableKey('M PANDITHAGE')).toBe(false);
    expect(isReliableKey('SR FERNANDO')).toBe(false);
    expect(isReliableKey('PYS PERERA')).toBe(true);
  });

  it('reads the board, the summary and the sector from a companyProfile reply', () => {
    const reply = {
      reqComSumInfo: [{ name: 'HAYLEYS PLC', sector: 'Capital Goods', boardType: 'Main Board' }],
      infoCompanyBusinessSummary: [{ title: 'Nature of Business', body: 'Holding company of the Hayleys Group.' }],
      topPosts: [{ directorId: 5824, firstName: 'M.', lastName: 'Pandithage', designationOther: 'Executive Chairman / CEO' }],
      infoCompanyDirector: [
        { directorId: 3784, firstName: 'S.C.(Executive Director)', lastName: 'Ganegoda' },
        { directorId: 9999, firstName: 'S. C. (Executive Director)', lastName: 'Ganegoda' }, // same person listed twice
      ],
    };
    const profile = companyProfileFromReply(reply);
    expect(profile.sector).toBe('Capital Goods');
    expect(profile.board).toBe('Main Board');
    expect(profile.businessSummary).toBe('Holding company of the Hayleys Group.');
    expect(profile.directors.map((director) => director.key)).toEqual(['M PANDITHAGE', 'SC GANEGODA']);
    expect(companyProfileFromReply(null).directors).toEqual([]);
  });
});

function series(stockId: number, returns: number[], volumeOn: (index: number) => number = () => 100): StockSeries {
  let close = 100;
  const points: [string, number, number][] = [[addDays('2026-01-01', 0), close, 100]];
  returns.forEach((value, index) => {
    close *= 1 + value;
    points.push([addDays('2026-01-01', index + 1), close, volumeOn(index)]);
  });
  return { stockId, symbol: `S${stockId}.N0000`, points };
}

describe('correlation', () => {
  const wave = Array.from({ length: 120 }, (_, index) => Math.sin(index) * 0.02);
  const noise = Array.from({ length: 120 }, (_, index) => Math.cos(index * 7.3) * 0.02);

  it('finds stocks that move together and ignores days one did not trade', () => {
    const found = topCorrelations([series(1, wave), series(2, wave.map((value) => value * 1.5)), series(3, noise)]);
    expect(found.get(1)?.[0].stockId).toBe(2);
    expect(found.get(1)?.[0].correlation).toBeCloseTo(1);
    expect(found.get(3)).toBeUndefined();
  });

  it('needs enough days traded together', () => {
    const thin = series(4, wave, (index) => (index < 100 ? 0 : 100)); // traded only 20 days
    const first = new Map(series(1, wave).points.slice(1).map(([date], index) => [date, wave[index]]));
    const second = new Map(thin.points.slice(101).map(([date], index) => [date, wave[100 + index]]));
    expect(correlation(first, second)).toBeNull();
  });
});

const groups = new Map<number, GroupMembership>([
  [1, { groupId: 1, groupName: 'Hayleys', parent: null }],
  [2, { groupId: 1, groupName: 'Hayleys', parent: { parentId: 1, pct: 52.1, asOf: '2026-09-30' } }],
  [3, { groupId: 1, groupName: 'Hayleys', parent: { parentId: 1, pct: 49.9, asOf: '2026-09-30' } }],
]);

function inputs(overrides: Partial<ConnectionInputs> = {}): ConnectionInputs {
  const fund = Array.from({ length: 10 }, (_, index) => ({ stockId: 10 + index, holderKey: 'EMPLOYEES PROVIDENT FUND', holderName: 'Employees Provident Fund', pct: 6 }));
  return {
    stocks: [
      { id: 1, symbol: 'HAYL.N0000', name: 'Hayleys PLC', sector: 'Capital Goods', marketCap: 80e9 },
      { id: 2, symbol: 'HAYC.N0000', name: 'Haycarb PLC', sector: 'Materials', marketCap: 30e9 },
      { id: 3, symbol: 'DIPD.N0000', name: 'Dipped Products PLC', sector: 'Materials', marketCap: 25e9 },
      { id: 4, symbol: 'TKYO.N0000', name: 'Tokyo Cement PLC', sector: 'Materials', marketCap: 28e9 },
      { id: 10, symbol: 'COMB.N0000', name: 'Commercial Bank PLC', sector: 'Banks', marketCap: 150e9 },
    ],
    groups,
    directors: [
      { stockId: 2, key: 'SC GANEGODA', name: 'S.C. Ganegoda' },
      { stockId: 3, key: 'SC GANEGODA', name: 'S.C. Ganegoda' },
      { stockId: 2, key: 'HSR KARIYAWASAN', name: 'H.S.R. Kariyawasan' },
      { stockId: 3, key: 'HSR KARIYAWASAN', name: 'H.S.R. Kariyawasan' },
      { stockId: 4, key: 'SR FERNANDO', name: 'S.R. Fernando' }, // common surname, two initials: not trusted
      { stockId: 3, key: 'SR FERNANDO', name: 'S.R. Fernando' },
    ],
    owners: [
      { stockId: 3, holderKey: 'EMPLOYEES PROVIDENT FUND', holderName: 'Employees Provident Fund', pct: 7 },
      { stockId: 4, holderKey: 'EMPLOYEES PROVIDENT FUND', holderName: 'Employees Provident Fund', pct: 8 },
      ...fund,
      { stockId: 3, holderKey: 'PERERA KAD', holderName: 'K.A.D. Perera', pct: 6 },
      { stockId: 4, holderKey: 'PERERA KAD', holderName: 'K.A.D. Perera', pct: 9 },
    ],
    correlations: new Map([[3, [{ stockId: 2, correlation: 0.71 }, { stockId: 4, correlation: 0.52 }]]]),
    ...overrides,
  };
}

describe('connections for one stock', () => {
  it('lists group, boards, owners, peers and price links', () => {
    const groupsFound = connectionsFor(3, inputs());
    expect(groupsFound.map((group) => group.kind)).toEqual(['group', 'directors', 'owners', 'peers', 'moves']);
    const [group, directors, owners, peers, moves] = groupsFound;
    expect(group.links[0]).toMatchObject({ symbol: 'HAYL.N0000', reason: 'Parent: holds 49.9% of this company', short: 'parent 50%' });
    expect(group.links[1]).toMatchObject({ symbol: 'HAYC.N0000', reason: 'Same group (Hayleys)' });
    expect(directors.links).toHaveLength(1); // the S.R. Fernando match is too common to trust
    expect(directors.links[0]).toMatchObject({ symbol: 'HAYC.N0000', short: '2 names' });
    expect(owners.links).toHaveLength(1); // EPF holds 5%+ of too many companies to count
    expect(owners.links[0].reason).toBe('Same big owner: K.A.D. Perera (6.0% here, 9.0% there)');
    expect(peers.links.map((link) => link.symbol)).toEqual(['TKYO.N0000', 'HAYC.N0000']);
    expect(moves.links[0].short).toBe('r 0.71');
  });

  it('shows the parent its subsidiaries and leaves out empty kinds', () => {
    const hayleys = connectionsFor(1, inputs({ directors: [], owners: [], correlations: new Map() }));
    expect(hayleys.map((group) => group.kind)).toEqual(['group']);
    expect(hayleys[0].links[0].reason).toBe('Subsidiary: this company holds 52.1%');
    expect(connectionsFor(999, inputs())).toEqual([]);
    expect(formatConnections('HAYL.N0000', hayleys)).toContain('Same business group:');
  });
});

describe('links between your holdings', () => {
  it('pairs holdings with every reason, biggest combined weight first', () => {
    const pairs = holdingLinks(
      [
        { stockId: 2, symbol: 'HAYC.N0000', weightPct: 20 },
        { stockId: 3, symbol: 'DIPD.N0000', weightPct: 15 },
        { stockId: 10, symbol: 'COMB.N0000', weightPct: 40 },
      ],
      inputs(),
    );
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ first: 'HAYC.N0000', second: 'DIPD.N0000', combinedWeightPct: 35 });
    expect(pairs[0].reasons.some((reason) => reason.startsWith('Same business group'))).toBe(true);
    expect(pairs[0].reasons.some((reason) => reason.startsWith('Shared directors'))).toBe(true);
  });
});

describe('knock-on news', () => {
  it('reports events at tied companies you do not hold, not peers or price look-alikes', () => {
    const events = [
      { stockId: 2, text: 'down 6.2% today.' },
      { stockId: 4, text: 'up 7.0% today.' }, // only a peer / owner of DIPD: owner link counts
      { stockId: 10, text: 'up 5.5% today.' }, // not tied
    ];
    const lines = connectedEventLines([3], events, inputs());
    expect(lines).toEqual(['HAYC (same group as your DIPD): down 6.2% today.', 'TKYO (same big owner as your DIPD): up 7.0% today.']);
    expect(connectedEventLines([2, 3], [{ stockId: 2, text: 'down' }], inputs())).toEqual([]); // you hold it yourself
  });

  it('adds a digest block and a bot command', () => {
    const base = { mode: 'evening' as const, date: '2026-11-28', brief: null, holdings: [], watchlist: [], macroEvents: [], activity: [] };
    expect(buildDigestBlocks({ ...base, connected: ['HAYC (same group as your DIPD): down 6.2% today.'] }).some((block) => block.startsWith('🔗 Companies tied to your holdings'))).toBe(true);
    expect(COMMANDS.some((command) => command.name === 'links')).toBe(true);
  });
});
