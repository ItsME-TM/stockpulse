// Tests for the Whales Telegram parts: alert lines, digest and weekly blocks, and the /whales /whale replies.
import { describe, expect, it } from 'vitest';
import { whaleAlertLines, WHALES_NOTE } from '@/lib/whales/alerts';
import { findWhaleByQuery } from '@/lib/whales/match';
import { buildDigestBlocks } from '@/lib/notify/digest';
import { buildWeeklyBlocks } from '@/lib/notify/weekly';
import { formatWhale, formatWhales } from '@/lib/telegram/format';
import { COMMANDS, parseCommand } from '@/lib/telegram/commands';
import type { FeedItem, WhaleWithHoldings } from '@/lib/whales/load';
import { toPlainText } from '@/lib/telegram/layout';

const whales = [{ id: 1, name: 'Dhammika Perera', aliases: ['W.D.D. Perera', 'Vallibel One PLC'] }];

const move = (overrides: Record<string, unknown> = {}) => ({
  stock_id: 7,
  symbol: 'ABC.N0000',
  as_of: '2026-09-30',
  holder_key: 'WDD PERERA',
  holder_name: 'Seylan Bank PLC/Mr. W.D.D. Perera',
  move: 'increased' as const,
  shares_before: 1_000_000,
  shares_after: 1_500_000,
  pct_before: 1,
  pct_after: 1.5,
  published_on: '2026-11-12',
  ...overrides,
});

describe('whaleAlertLines', () => {
  it('writes a line for a recent move of someone you follow, with the list date', () => {
    expect(whaleAlertLines([move()], whales, '2026-11-26')).toEqual([
      'Dhammika Perera: Seylan Bank PLC/Mr. W.D.D. Perera raised their holding in ABC: 1,000,000 (1.00%) -> 1,500,000 (1.50%) (top-20 list of 2026-09-30, report out 2026-11-12)',
    ]);
  });

  it('leaves out other holders and old reports', () => {
    expect(whaleAlertLines([move({ holder_key: 'SOMEONE ELSE' })], whales, '2026-11-26')).toEqual([]);
    expect(whaleAlertLines([move({ published_on: '2026-08-01' })], whales, '2026-11-26')).toEqual([]);
  });
});

describe('findWhaleByQuery', () => {
  it('finds by any part of the name or a variant', () => {
    expect(findWhaleByQuery('perera', whales)?.id).toBe(1);
    expect(findWhaleByQuery('vallibel', whales)?.id).toBe(1);
    expect(findWhaleByQuery('nobody', whales)).toBeNull();
    expect(findWhaleByQuery('  ', whales)).toBeNull();
  });
});

describe('digest and weekly blocks', () => {
  it('adds the investors-you-follow block only when there is something', () => {
    const base = { mode: 'evening' as const, date: '2026-11-26', brief: null, holdings: [], watchlist: [], macroEvents: [], activity: [] };
    expect(buildDigestBlocks({ ...base, whaleMoves: [] }).some((block) => block.includes('Investors you follow'))).toBe(false);
    const block = buildDigestBlocks({ ...base, whaleMoves: ['Dhammika Perera: a move'] }).find((text) => text.includes('Investors you follow'));
    expect(block).toBe(`🐋 Investors you follow\n• Dhammika Perera: a move\n${WHALES_NOTE}`);
  });

  it('lists this week\'s moves in the weekly report', () => {
    const blocks = buildWeeklyBlocks({
      weekEnd: '2026-11-28',
      valueNow: null,
      valueWeekAgo: null,
      aspiWeekPct: null,
      movers: [],
      brokenRules: [],
      comingUp: [],
      journalDue: [],
      directorDealings: [],
      goalLine: null,
      whaleLines: ['Dhammika Perera: a move'],
    });
    expect(blocks).toContain('🐋 Investors you follow (public filings)\n• Dhammika Perera: a move');
  });
});

describe('bot replies', () => {
  const whale: WhaleWithHoldings = {
    id: 1,
    name: 'Dhammika Perera',
    aliases: [],
    notes: null,
    totalValueRs: 2_500_000_000,
    holdings: [
      { stockId: 7, symbol: 'ABC.N0000', asOf: '2026-09-30', shares: 1_500_000, pct: 1.5, sharesBefore: 1_000_000, pctBefore: 1, inLatestList: true, latestListDate: '2026-09-30', names: ['x'], valueRs: 2_500_000_000 },
      { stockId: 8, symbol: 'XYZ.N0000', asOf: '2026-06-30', shares: 100_000, pct: 0.4, sharesBefore: null, pctBefore: null, inLatestList: false, latestListDate: '2026-09-30', names: ['x'], valueRs: null },
    ],
  };
  const feed: FeedItem[] = [{ date: '2026-11-12', whaleId: 1, whaleName: 'Dhammika Perera', stockId: 7, symbol: 'ABC.N0000', kind: 'top20', move: 'increased', text: 'raised', url: null }];

  it('has the commands in the menu and parses /whale with a name', () => {
    expect(COMMANDS.some((command) => command.name === 'whales')).toBe(true);
    expect(parseCommand('/whale Dhammika Perera')?.rawArgs).toEqual(['Dhammika', 'Perera']);
  });

  it('/whales shows current holdings and moves', () => {
    const text = toPlainText(formatWhales([whale], feed));
    expect(text).toContain('🐋 Dhammika Perera\n1 stock(s) in the latest top-20 lists, about Rs 2.5 bn');
    expect(text).toContain('• ABC 1.50% · Rs 2.5 bn\n   list of 2026-09-30, +500,000 vs the list before');
    expect(text).not.toContain('XYZ');
    expect(text).toContain('• 2026-11-12 Dhammika Perera · ABC: raised');
    expect(formatWhales([], [])).toContain('not following any investors');
  });

  it('/whale shows every holding, including ones that left the top 20', () => {
    expect(toPlainText(formatWhale(whale, feed, 'perera'))).toContain('• XYZ 0.40%\n   list of 2026-06-30\n   not in the 2026-09-30 top 20');
    expect(formatWhale(null, [], 'nobody')).toContain('not following anyone matching "nobody"');
  });
});
