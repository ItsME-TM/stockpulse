// Tests for a tracked investor's holdings and the moves feed (lib/whales/holdings.ts, load.ts sortFeed).
import { describe, expect, it } from 'vitest';
import { buildHoldings, changeText } from '@/lib/whales/holdings';
import { FeedItem, sortFeed } from '@/lib/whales/load';
import { summariseOwnership } from '@/lib/whales/concentration';
import { followedHolderKeys } from '@/lib/whales/match';
import { moveEvents } from '@/lib/whales/evidence';

const row = (stockId: number, asOf: string, shares: number, pct: number | null = null, name = 'Mr. W.D.D. Perera') => ({
  stock_id: stockId,
  symbol: `S${stockId}`,
  as_of: asOf,
  holder_name: name,
  shares,
  pct,
});

describe('buildHoldings', () => {
  it('uses the newest list, compares with the list before, and adds accounts together', () => {
    const rows = [
      row(1, '2026-09-30', 800, 8, 'Mr. W.D.D. Perera'),
      row(1, '2026-09-30', 200, 2, 'Seylan Bank PLC/Mr. W.D.D. Perera'),
      row(1, '2026-06-30', 900, 9),
    ];
    const [holding] = buildHoldings(rows, new Map([[1, ['2026-09-30', '2026-06-30']]]));
    expect(holding.shares).toBe(1000);
    expect(holding.pct).toBe(10);
    expect(holding.sharesBefore).toBe(900);
    expect(holding.inLatestList).toBe(true);
    expect(holding.names).toHaveLength(2);
    expect(changeText(holding)).toBe('+100');
  });

  it('marks a holder missing from the newest list, and a new entry', () => {
    const holdings = buildHoldings(
      [row(1, '2026-06-30', 500, 5), row(2, '2026-09-30', 300, 3)],
      new Map([
        [1, ['2026-09-30', '2026-06-30']],
        [2, ['2026-09-30', '2026-06-30']],
      ]),
    );
    expect(holdings.map((holding) => holding.stockId)).toEqual([2, 1]);
    expect(holdings[1].inLatestList).toBe(false);
    expect(holdings[1].latestListDate).toBe('2026-09-30');
    expect(changeText(holdings[0])).toBe('new in the top 20');
  });

  it('has nothing to compare with when only one list is on file', () => {
    const [holding] = buildHoldings([row(1, '2026-09-30', 500)], new Map([[1, ['2026-09-30']]]));
    expect(holding.sharesBefore).toBeNull();
    expect(changeText(holding)).toBe('');
    expect(changeText({ shares: 400, sharesBefore: 500 })).toBe('-100');
    expect(changeText({ shares: 500, sharesBefore: 500 })).toBe('no change');
  });
});

describe('sortFeed', () => {
  it('puts the newest first and caps the list', () => {
    const item = (date: string): FeedItem => ({ date, whaleId: 1, whaleName: 'A', stockId: 1, symbol: 'S1', kind: 'dealing', move: null, text: date, url: null });
    expect(sortFeed([item('2026-01-01'), item('2026-03-01'), item('2026-02-01')], 2).map((entry) => entry.date)).toEqual(['2026-03-01', '2026-02-01']);
  });
});

describe('summariseOwnership', () => {
  const holder = (rank: number, pct: number | null, name = `Holder ${rank}`) => ({ rank, holder_name: name, holder_key: name.toUpperCase(), shares: (pct ?? 1) * 1000, pct });

  it('is normal for a widely held stock', () => {
    const summary = summariseOwnership('2026-09-30', [holder(1, 12), holder(2, 8), holder(3, 5)], 45, 'ABC');
    expect(summary.level).toBe('normal');
    expect(summary.top20Pct).toBe(25);
    expect(summary.warning).toBeNull();
  });

  it('warns, with facts only, when one holder owns most of the company', () => {
    const summary = summariseOwnership('2026-09-30', [holder(1, 72, 'Parent PLC'), holder(2, 20)], 8, 'XYZ');
    expect(summary.level).toBe('very_high');
    expect(summary.largestName).toBe('Parent PLC');
    expect(summary.warning).toBe(
      'XYZ: the largest holder owns 72%, the top 20 own 92%, the public holds 8% (list of 2026-09-30). Few shares trade freely, so small trades can move the price a lot and a big position can be hard to sell.',
    );
  });

  it('flags a high top-20 total or a low public holding, and skips the total when a % is missing', () => {
    expect(summariseOwnership('2026-09-30', [holder(1, 25), holder(2, 25), holder(3, 25), holder(4, 20)], null, 'A').level).toBe('high');
    expect(summariseOwnership('2026-09-30', [holder(1, 10)], 15, 'B').level).toBe('high');
    expect(summariseOwnership('2026-09-30', [holder(1, 10), holder(2, null)], null, 'C').top20Pct).toBeNull();
  });
});

describe('followedHolderKeys', () => {
  it('maps the holders you follow to the whale name', () => {
    const followed = followedHolderKeys([{ holder_key: 'WDD PERERA' }, { holder_key: 'SOMEONE ELSE' }], [{ id: 1, name: 'Dhammika Perera', aliases: ['W.D.D. Perera'] }]);
    expect(Array.from(followed.entries())).toEqual([['WDD PERERA', 'Dhammika Perera']]);
  });
});

describe('moveEvents', () => {
  const move = (overrides: Partial<{ stock_id: number; holder_key: string; move: string; pct_before: number | null; pct_after: number | null; published_on: string | null }>) => ({
    stock_id: 1,
    holder_key: 'SOMEONE',
    move: 'increased',
    pct_before: 5,
    pct_after: 6.5,
    published_on: '2026-11-10',
    ...overrides,
  });
  const whales = [{ id: 1, name: 'Vallibel One PLC', aliases: [] }];

  it('counts big stake raises and followed investors buying, dated by publication', () => {
    const events = moveEvents(
      [
        move({}),
        move({ pct_after: 5.4 }),
        move({ move: 'new', pct_before: null, pct_after: 2.5 }),
        move({ holder_key: 'VALLIBEL ONE', pct_after: 5.2 }),
        move({ move: 'cut', pct_after: 1 }),
        move({ published_on: null }),
      ],
      whales,
    );
    expect(events.map((event) => event.kind)).toEqual(['holder_raise', 'holder_raise', 'whale_buy']);
    expect(events[0].date).toBe('2026-11-10');
  });
});
