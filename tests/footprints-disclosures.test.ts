// Tests: whale footprints (unusual trading near investors you follow) and live disclosure alerts.
import { describe, expect, it } from 'vitest';
import { ConnectionInputs } from '@/lib/connections/connections';
import { findWhaleFootprints, footprintLine, FootprintSignal, WhaleStake } from '@/lib/whales/footprints';
import { disclosureAlerts, DisclosureAlertInput } from '@/lib/alerts/disclosures';
import { buildDigestBlocks } from '@/lib/notify/digest';
import { CseAnnouncement } from '@/lib/sources/cse';

const HOLD = 1; // held by the investor you follow
const TIED = 2; // shares a director with HOLD
const LONE = 3; // no ties
const MINE = 4; // you hold it

const STOCKS = [
  { id: HOLD, symbol: 'HOLD.N0000', name: 'HOLD PLC', sector: 'Banks', marketCap: 1e10 },
  { id: TIED, symbol: 'TIED.N0000', name: 'TIED PLC', sector: 'Capital Goods', marketCap: 1e9 },
  { id: LONE, symbol: 'LONE.N0000', name: 'LONE PLC', sector: 'Hotels', marketCap: 1e9 },
  { id: MINE, symbol: 'MINE.N0000', name: 'MINE PLC', sector: 'Hotels', marketCap: 1e9 },
];

const INPUTS: ConnectionInputs = {
  stocks: STOCKS,
  groups: new Map(),
  directors: [
    { stockId: HOLD, key: 'SC GANEGODA', name: 'S.C. Ganegoda' },
    { stockId: TIED, key: 'SC GANEGODA', name: 'S.C. Ganegoda' },
  ],
  owners: [],
  correlations: new Map(),
};

const STAKES: WhaleStake[] = [{ whaleName: 'Dhammika Perera', stockId: HOLD, symbol: 'HOLD.N0000', pct: 12.5, asOf: '2026-09-30' }];

function signal(stockId: number, label: string, noNews = false): FootprintSignal {
  return { stockId, symbol: STOCKS.find((stock) => stock.id === stockId)?.symbol ?? '?', label, noNews };
}

describe('whale footprints', () => {
  it('flags a stock the investor holds, and one tied to it, but not an unrelated stock', () => {
    const found = findWhaleFootprints([signal(TIED, 'Volume spike', true), signal(HOLD, 'Steady buying pattern'), signal(LONE, 'Volume spike')], STAKES, INPUTS);
    expect(found.map((footprint) => footprint.symbol)).toEqual(['HOLD.N0000', 'TIED.N0000']); // a direct stake first
    expect(found[0].direct).toBe(true);
    expect(found[0].ties).toEqual(['Dhammika Perera holds 12.50% (top-20 list of 2026-09-30)']);
    expect(found[1].direct).toBe(false);
    expect(found[1].ties[0]).toContain('tied to HOLD (shared directors), where Dhammika Perera holds 12.50%');
  });

  it('merges several signals on one stock and says when no news explains it', () => {
    const [footprint] = findWhaleFootprints([signal(HOLD, 'Volume spike', true), signal(HOLD, 'Price breakout')], STAKES, INPUTS);
    expect(footprint.labels).toEqual(['Volume spike', 'Price breakout']);
    expect(footprintLine(footprint)).toBe(
      'HOLD: volume spike + price breakout with no news to explain it. Dhammika Perera holds 12.50% (top-20 list of 2026-09-30).',
    );
  });

  it('finds nothing without followed investors or without signals', () => {
    expect(findWhaleFootprints([signal(HOLD, 'Volume spike')], [], INPUTS)).toEqual([]);
    expect(findWhaleFootprints([], STAKES, INPUTS)).toEqual([]);
  });

  it('adds an evening digest block with the caution note', () => {
    const blocks = buildDigestBlocks({
      mode: 'evening',
      date: '2026-12-04',
      brief: null,
      holdings: [],
      watchlist: [],
      macroEvents: [],
      activity: [],
      footprints: ['HOLD: volume spike.'],
    });
    const block = blocks.find((text) => text.includes('Whale footprints'));
    expect(block).toContain('• HOLD: volume spike.');
    expect(block).toContain('not proof');
  });
});

const TODAY = '2026-12-04';
const TODAY_ISO = '2026-12-04T05:00:00Z'; // 10:30 SLT

function announcement(title: string, symbol: string | null, publishedAt: string | null = TODAY_ISO, url = `https://cdn.cse.lk/${title.length}`): CseAnnouncement {
  return { title, url, publishedAt, symbol, company: null, category: null };
}

function input(announcements: CseAnnouncement[]): DisclosureAlertInput {
  return {
    announcements,
    stocks: STOCKS.map(({ id, symbol, name }) => ({ id, symbol, name })),
    trackedIds: new Set([MINE]),
    whaleStockIds: new Map([[HOLD, 'Dhammika Perera']]),
    whales: [{ id: 1, name: 'Dhammika Perera', aliases: ['W.D.D. Perera'] }],
    today: TODAY,
  };
}

describe('live disclosure alerts', () => {
  it('sends your stocks, take-overs anywhere, and big-stake news in stocks the investor holds', () => {
    const alerts = disclosureAlerts(
      input([
        announcement('MINE PLC: Rights Issue', 'MINE.N0000'),
        announcement('LONE PLC: Mandatory Offer by XYZ Holdings', 'LONE.N0000'),
        announcement('HOLD PLC: Disclosure on Major Shareholding', 'HOLD.N0000'),
        announcement('LONE PLC: Dealings by Directors', 'LONE.N0000'), // unrelated stock, ordinary disclosure: skipped
        announcement('LONE PLC: Interim Financial Statements', 'LONE.N0000'), // not a classified disclosure: skipped
      ]),
    );
    expect(alerts.map((alert) => alert.message.slice(0, alert.message.indexOf(':')))).toEqual([
      '📢 MINE (your stock)',
      '📢 LONE (whole market)',
      '📢 HOLD (Dhammika Perera holds this stock)',
    ]);
    expect(alerts.every((alert) => alert.key.startsWith('disclosure:'))).toBe(true);
  });

  it('sends anything that names an investor you follow', () => {
    const [alert] = disclosureAlerts(input([announcement('TIED PLC: Dealings by Directors - W.D.D. Perera', 'TIED.N0000')]));
    expect(alert.message).toContain('names Dhammika Perera, who you follow');
  });

  it('skips announcements from earlier days, without a date, or seen twice', () => {
    const repeat = announcement('MINE PLC: Rights Issue', 'MINE.N0000');
    const alerts = disclosureAlerts(
      input([
        announcement('MINE PLC: Rights Issue - old', 'MINE.N0000', '2026-12-03T05:00:00Z'),
        announcement('MINE PLC: Buy-back of shares', 'MINE.N0000', null),
        repeat,
        repeat,
      ]),
    );
    expect(alerts).toHaveLength(1);
  });

  it('finds the stock from the title when the row has no symbol', () => {
    const [alert] = disclosureAlerts(input([announcement('MINE PLC: Private Placement', null)]));
    expect(alert.message).toContain('MINE (your stock)');
  });
});
