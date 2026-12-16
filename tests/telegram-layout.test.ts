// Tests: the shared layout of bot replies, the HTML they are sent as, /help groups and the /sectors gaps.
import { afterEach, describe, expect, it } from 'vitest';
import { bold, item, move, note, title, toPlainText, toTelegramHtml } from '@/lib/telegram/layout';
import { COMMANDS, helpText } from '@/lib/telegram/commands';
import { formatSectors } from '@/lib/telegram/format';
import { mergeTradingDates, periodDates, sectorMoves, type SectorMove } from '@/lib/market/sectors';
import { sendTelegram } from '@/lib/notify/telegram';

describe('reply layout', () => {
  it('shows moves with arrows and a dash when there is no figure', () => {
    expect(move(1.514)).toBe('▲ +1.51%');
    expect(move(-0.78)).toBe('▼ -0.78%');
    expect(move(0)).toBe('▪ 0.00%');
    expect(move(-0.001)).toBe('▪ 0.00%');
    expect(move(null)).toBe('—');
  });

  it('puts an item name on its own line and indents its details', () => {
    expect(toPlainText(item('JKH', 'Rs 18.50', null, 'HOLD'))).toBe('▸ JKH\n   Rs 18.50\n   HOLD');
    expect(toPlainText(title('📊', 'Sector moves', 'To 2026-12-15'))).toBe('📊 Sector moves\nTo 2026-12-15');
  });

  it('escapes the text for Telegram HTML and only turns its own markers into tags', () => {
    const text = `${title('🧪', 'P/E < 10 & cheap')}\n${note('a <b>fake</b> tag')}\nrise -> fall`;
    expect(toTelegramHtml(text)).toBe('🧪 <b>P/E &lt; 10 &amp; cheap</b>\nℹ️ <i>a &lt;b&gt;fake&lt;/b&gt; tag</i>\nrise -&gt; fall');
  });

  it('drops a marker that lost its partner when a long reply was cut', () => {
    const cut = bold('Banks and finance').slice(0, 6);
    expect(toTelegramHtml(cut)).toBe('Banks');
    expect(toPlainText(cut)).toBe('Banks');
  });
});

describe('sending formatted replies', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('sends HTML, and the plain words if Telegram cannot read the formatting', async () => {
    const bodies: any[] = [];
    let calls = 0;
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      calls += 1;
      return { ok: calls > 1, status: calls > 1 ? 200 : 400 } as Response;
    }) as any;
    await sendTelegram(`${bold('Banks')} up`, { formatted: true });
    expect(bodies[0]).toMatchObject({ text: '<b>Banks</b> up', parse_mode: 'HTML' });
    expect(bodies[1].text).toBe('Banks up');
    expect(bodies[1].parse_mode).toBeUndefined();
  });

  it('sends other messages as plain text', async () => {
    const bodies: any[] = [];
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200 } as Response;
    }) as any;
    await sendTelegram('Digest <ASPI up>');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({ chat_id: process.env.TELEGRAM_CHAT_ID, text: 'Digest <ASPI up>' });
  });
});

describe('/help', () => {
  it('lists every command exactly once, in groups', () => {
    const text = toPlainText(helpText());
    for (const command of COMMANDS) {
      const usage = command.args ? `/${command.name} ${command.args}\n` : `/${command.name}\n`;
      expect(text.split(usage).length - 1).toBe(1);
    }
    expect(text).toContain('💼 Your money\n/portfolio\n');
    expect(text).not.toContain('More\n');
  });
});

describe('/sectors', () => {
  const banks: SectorMove = { sector: 'Banks', stocks: 12, changes: { week: 1.5, month: null, quarter: null }, risingShare: null, isYours: true };
  const hotels: SectorMove = { sector: 'Hotels', stocks: 8, changes: { week: -0.8, month: null, quarter: null }, risingShare: null, isYours: false };

  it('puts each sector on two short lines and explains missing figures', () => {
    const text = toPlainText(formatSectors([banks, hotels], '2026-12-15', 18));
    expect(text).toContain('⭐ Banks\n   1W ▲ +1.50%   1M —   3M —');
    expect(text).toContain('▸ Hotels\n   1W ▼ -0.80%   1M —   3M —');
    expect(text).toContain('1 month needs 22 and 3 months needs 64 trading days of prices, and only 18 are on file');
    expect(text).toContain('Best week first');
  });

  it('says when a sector has too few priced stocks instead', () => {
    const text = toPlainText(formatSectors([{ ...banks, changes: { week: 1, month: 2, quarter: null } }], '2026-12-15', 80));
    expect(text).toContain('fewer than 2 stocks in that sector have prices from back then');
    expect(text).toContain('Best month first');
  });

  it('sorts by the week while month figures are missing', () => {
    const stocks = [
      { id: 1, sector: 'Hotels' },
      { id: 2, sector: 'Hotels' },
      { id: 3, sector: 'Banks' },
      { id: 4, sector: 'Banks' },
    ];
    const closes = new Map([
      ['2026-12-08', new Map([[1, 100], [2, 100], [3, 100], [4, 100]])],
      ['2026-12-15', new Map([[1, 99], [2, 99], [3, 102], [4, 102]])],
    ]);
    const moves = sectorMoves(stocks, closes, { now: '2026-12-15', past: { week: '2026-12-08', month: null, quarter: null } }, new Set());
    expect(moves.map((sector) => sector.sector)).toEqual(['Banks', 'Hotels']);
  });

  it('finds the month-ago date from stock price days when the ASPI history is short', () => {
    const priceDays = Array.from({ length: 30 }, (_, index) => `2026-11-${String(index + 1).padStart(2, '0')}`);
    const aspiDays = priceDays.slice(-10);
    expect(periodDates(mergeTradingDates(aspiDays))?.past.month).toBeNull();
    const dates = periodDates(mergeTradingDates(aspiDays, priceDays, aspiDays));
    expect(dates?.now).toBe('2026-11-30');
    expect(dates?.past.month).toBe('2026-11-09');
  });
});
