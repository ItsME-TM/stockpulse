// Tests for the top-20 shareholder reader and the name cleaner (lib/whales).
import { describe, expect, it } from 'vitest';
import { holderKey, nameKey, splitHeldThrough } from '@/lib/whales/names';
import { findPublicHolding, parseHolderLine, parseTopHolders } from '@/lib/whales/shareholders';
import { pickReportsToRead } from '@/lib/whales/store';
import { diffLists, moveSentence } from '@/lib/whales/moves';
import { findWhaleForKey, findWhaleInText, likePatterns, parseAliases, whaleKeys } from '@/lib/whales/match';

describe('name cleaning', () => {
  it('drops titles, company words and punctuation, and joins initials', () => {
    expect(nameKey('Mr. W.D.D. Perera')).toBe('WDD PERERA');
    expect(nameKey('Mr W. D. D. Perera')).toBe('WDD PERERA');
    expect(nameKey('WDD Perera')).toBe('WDD PERERA');
    expect(nameKey('Vallibel One PLC')).toBe('VALLIBEL ONE');
    expect(nameKey('Hayleys (Private) Limited')).toBe('HAYLEYS');
    expect(nameKey('Mr. A. Silva & Mrs. B. Silva')).toBe('A SILVA AND B SILVA');
  });

  it('splits a margin account prefix off the owner', () => {
    expect(splitHeldThrough('Seylan Bank PLC/Mr. W.D.D. Perera')).toEqual({ owner: 'Mr. W.D.D. Perera', heldThrough: 'Seylan Bank PLC' });
    expect(holderKey('Seylan Bank PLC/Mr. W.D.D. Perera')).toBe('WDD PERERA');
    expect(holderKey('Seylan Bank PLC / W.D.D.Perera')).toBe('WDD PERERA');
  });

  it('does not treat "A/C" as a margin prefix', () => {
    expect(splitHeldThrough('Bank of Ceylon A/C Ceybank Unit Trust').heldThrough).toBeNull();
    expect(holderKey('Bank of Ceylon A/C Ceybank Unit Trust')).toBe('BANK OF CEYLON AC CEYBANK UNIT TRUST');
  });
});

describe('parseHolderLine', () => {
  it('reads rank, name, shares and %', () => {
    expect(parseHolderLine('1  Vallibel One PLC  245,123,456  51.25')).toEqual({ rank: 1, name: 'Vallibel One PLC', shares: 245123456, pct: 51.25 });
    expect(parseHolderLine('12.  Mr. K. Fernando  1,250,000  0.26%')).toEqual({ rank: 12, name: 'Mr. K. Fernando', shares: 1250000, pct: 0.26 });
  });

  it('does not read an account number in the name as shares', () => {
    expect(parseHolderLine('4  Hatton National Bank PLC A/C No 1  3,400,000  1.20')).toEqual({
      rank: 4,
      name: 'Hatton National Bank PLC A/C No 1',
      shares: 3400000,
      pct: 1.2,
    });
  });

  it('takes the newer column when two dates are shown side by side', () => {
    expect(parseHolderLine('2  Employees Provident Fund  10,000,000  5.00  9,500,000  4.75')?.shares).toBe(10000000);
  });

  it('ignores headings and dates', () => {
    expect(parseHolderLine('No.  Name of Shareholder  No. of Shares  %')).toBeNull();
    expect(parseHolderLine('As at 30th September 2026')).toBeNull();
  });
});

const REPORT_PAGES = [
  'STATEMENT OF FINANCIAL POSITION\nTotal equity  1,234,567',
  [
    'SHARE INFORMATION',
    'TWENTY LARGEST SHAREHOLDERS',
    'As at 30th September 2026',
    'No.  Name of Shareholder  No. of Shares  %',
    '1  Vallibel One PLC  245,123,456  51.25',
    '2  Seylan Bank PLC/Mr. W.D.D. Perera  20,000,000  4.18',
    '3  Employees Provident Fund  10,000,000  2.09',
    '4  Hatton National Bank PLC/Dhammika',
    'Perera  8,000,000  1.67',
    '5  Mr. K. Fernando  1,250,000  0.26',
    '6  Bank of Ceylon A/C Ceybank Unit Trust  1,100,000  0.23',
    'Public holding percentage as at 30th September 2026 was 32.15%',
  ].join('\n'),
];

describe('parseTopHolders', () => {
  it('finds the list, its date and the public holding', () => {
    const list = parseTopHolders(REPORT_PAGES);
    expect(list?.asOf).toBe('2026-09-30');
    expect(list?.publicHoldingPct).toBe(32.15);
    expect(list?.holders.map((holder) => holder.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(list?.holders[3]).toEqual({ rank: 4, name: 'Hatton National Bank PLC/Dhammika Perera', shares: 8000000, pct: 1.67 });
  });

  it('glues a wrapped name onto the row above', () => {
    const page = [
      'TOP 20 SHAREHOLDERS',
      '1  Mr. A. Perera  5,000,000  10.00',
      '2  Commercial Bank of Ceylon PLC/Mr.  4,000,000  8.00',
      'Kandauda Dhammika Perera',
      '3  Mr. B. Silva  3,000,000  6.00',
      '4  Mr. C. Dias  2,000,000  4.00',
      '5  Mr. D. Kumar  1,000,000  2.00',
    ].join('\n');
    const list = parseTopHolders([page]);
    expect(list?.holders[1].name).toBe('Commercial Bank of Ceylon PLC/Mr. Kandauda Dhammika Perera');
    expect(holderKey(list?.holders[1].name ?? '')).toBe('KANDAUDA DHAMMIKA PERERA');
  });

  it('stops at a second list (rank starts again)', () => {
    const page = [
      'TWENTY MAJOR SHAREHOLDERS - VOTING',
      ...[1, 2, 3, 4, 5].map((rank) => `${rank}  Holder ${'ABCDE'[rank - 1]}  ${rank},000,000  ${rank}.00`),
      'TWENTY MAJOR SHAREHOLDERS - NON VOTING',
      '1  Other Holder  9,000,000  9.00',
    ].join('\n');
    expect(parseTopHolders([page])?.holders).toHaveLength(5);
  });

  it('continues the table on the next page', () => {
    const first = ['Twenty Largest Shareholders', '1  Holder Alpha  9,000,000  9.00', '2  Holder Beta  8,000,000  8.00', '3  Holder Gamma  7,000,000  7.00'].join('\n');
    const second = ['Page 14', '4  Holder Delta  6,000,000  6.00', '5  Holder Epsilon  5,000,000  5.00'].join('\n');
    const list = parseTopHolders([first, second]);
    expect(list?.holders.map((holder) => holder.name)).toEqual(['Holder Alpha', 'Holder Beta', 'Holder Gamma', 'Holder Delta', 'Holder Epsilon']);
  });

  it('skips a page that only mentions the list, and returns null without one', () => {
    expect(parseTopHolders(['The twenty largest shareholders are shown on page 15.'])).toBeNull();
    expect(parseTopHolders(['Income statement only'])).toBeNull();
  });

  it('reads the public holding sentence', () => {
    expect(findPublicHolding(['Float adjusted market cap', 'The public shareholding was 19.8% as at 30.09.2026'])).toBe(19.8);
  });
});

describe('pickReportsToRead', () => {
  const report = (reportId: number, stockId: number, periodEnd: string, status: string | null = null, title = 'Interim Financial Statements') => ({
    report_id: reportId,
    stock_id: stockId,
    title,
    url: `https://cdn.cse.lk/${reportId}.pdf`,
    period_end: periodEnd,
    uploaded_at: `${periodEnd}T10:00:00Z`,
    holders_status: status,
  });

  it('keeps the newest two periods per stock that are still unread, tracked stocks first', () => {
    const picked = pickReportsToRead(
      [
        report(1, 10, '2026-09-30'),
        report(2, 10, '2026-06-30', 'ok'),
        report(3, 10, '2026-03-31'),
        report(4, 20, '2026-09-30'),
        report(5, 20, '2026-09-30', null, 'Errata to the interim statements'),
      ],
      new Set([20]),
    );
    expect(picked.map((row) => row.report_id)).toEqual([4, 1]);
  });
});

describe('diffLists and moveSentence', () => {
  const entry = (key: string, shares: number, pct: number | null = null) => ({ holder_key: key, holder_name: key, shares, pct });

  it('finds new, increased, cut and left holders, and skips unchanged ones', () => {
    const previous = [entry('A', 100, 1), entry('B', 200, 2), entry('C', 300, 3), entry('D', 400, 4)];
    const current = [entry('A', 150, 1.5), entry('B', 100, 1), entry('C', 300, 3), entry('E', 500, 5)];
    const moves = diffLists(previous, current);
    expect(moves.map((move) => `${move.holderKey}:${move.move}`)).toEqual(['A:increased', 'B:cut', 'E:new', 'D:left']);
  });

  it('adds up the same investor holding through two accounts', () => {
    const moves = diffLists([entry('WDD PERERA', 1000, 1)], [entry('WDD PERERA', 800, 0.8), entry('WDD PERERA', 400, 0.4)]);
    expect(moves).toHaveLength(1);
    expect(moves[0].move).toBe('increased');
    expect(moves[0].sharesAfter).toBe(1200);
    expect(moves[0].pctAfter).toBeCloseTo(1.2);
  });

  it('writes plain fact sentences', () => {
    const [move] = diffLists([entry('X', 10_000_000, 5)], [entry('X', 12_000_000, 6)]);
    expect(moveSentence(move, 'ABC.N0000')).toBe('X raised their holding in ABC.N0000: 10,000,000 (5.00%) -> 12,000,000 (6.00%)');
    const [left] = diffLists([entry('Y', 500_000)], []);
    expect(moveSentence(left, 'ABC')).toBe('Y is no longer in the top 20 in ABC (had 500,000 shares)');
  });
});

describe('whale matching', () => {
  const whales = [
    { id: 1, name: 'Dhammika Perera', aliases: ['W.D.D. Perera', 'Vallibel One PLC', 'Perera'] },
    { id: 2, name: 'Employees Provident Fund', aliases: [] },
  ];

  it('builds keys and drops ones too short to be safe', () => {
    expect(whaleKeys(whales[0])).toEqual(['DHAMMIKA PERERA', 'WDD PERERA', 'VALLIBEL ONE']);
    expect(whaleKeys({ name: 'ABC', aliases: ['Hayleys PLC', 'Fernando'] })).toEqual(['HAYLEYS']);
  });

  it('matches whole words in holder keys and free text', () => {
    expect(findWhaleForKey(holderKey('Seylan Bank PLC/Mr. W.D.D. Perera'), whales)?.id).toBe(1);
    expect(findWhaleForKey(holderKey('Vallibel One PLC'), whales)?.id).toBe(1);
    expect(findWhaleForKey('AWDD PERERAS', whales.slice(1))).toBeNull();
    expect(findWhaleInText('Employees Provident Fund (EPF)', whales)?.id).toBe(2);
    expect(findWhaleInText(null, whales)).toBeNull();
  });

  it('builds database patterns and reads typed aliases', () => {
    expect(likePatterns([whales[1]])).toEqual(['%EMPLOYEES PROVIDENT FUND%']);
    expect(parseAliases('W.D.D. Perera\nVallibel One PLC, ,Vallibel One PLC')).toEqual(['W.D.D. Perera', 'Vallibel One PLC']);
  });
});
