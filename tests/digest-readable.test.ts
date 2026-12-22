// Tests: the Telegram digest in plain words. Figures are from a real digest of December 2026.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { splitAction } from '@/lib/notify/action';
import { closeToChange, confidenceWord, explainAnalysis } from '@/lib/notify/explain';
import { buildDigestBlocks, DigestActivity, packMessages, stockBlock } from '@/lib/notify/digest';
import { formatActivity } from '@/lib/telegram/format';
import { toPlainText, toTelegramHtml } from '@/lib/telegram/layout';
import { assessManipulationRisk } from '@/lib/activity/risk';

const DATE = '2026-12-21';
const sentRows: { alert_key: string }[] = [];
const upserted: any[] = [];
let readError: { message: string } | null = null;
vi.mock('@/lib/db/server', () => ({
  getServiceClient: () => ({
    from: () => {
      const query: any = {
        select: () => query,
        like: () => query,
        gte: () => Promise.resolve({ data: readError ? null : sentRows, error: readError }),
        upsert: (rows: any[]) => {
          upserted.push(...rows);
          return Promise.resolve({ error: null });
        },
      };
      return query;
    },
  }),
}));

function signal(symbol: string, type: string, overrides: Partial<DigestActivity> = {}): DigestActivity {
  return {
    key: `activity:${symbol}:${type}:${DATE}`, type, tradeDate: DATE, symbol, name: `${symbol} PLC`, label: 'Volume spike', reason: '',
    severity: 'high', riskLevel: 'low', riskReasons: [], isTracked: false, ...overrides,
  };
}

const SMALL_ILLIQUID = { marketCap: 5e9, averageTurnover20d: 1e6 };
const bopl = assessManipulationRisk({ ...SMALL_ILLIQUID, priceMove5dPct: 12, hasNewsOrDisclosure: true });
const semb = assessManipulationRisk({ ...SMALL_ILLIQUID, priceMove5dPct: 11, hasNewsOrDisclosure: false });
const kcab = assessManipulationRisk({ marketCap: 20e9, averageTurnover20d: 1e6, priceMove5dPct: 2, hasNewsOrDisclosure: false });

const ACTIVITY = [
  signal('BOPL', 'volume_spike', { value: 17.5, isTracked: true, riskLevel: bopl.level, riskReasons: bopl.reasons, priceMove5dPct: 12 }),
  signal('SLTL', 'volume_spike', { value: 9.6, isTracked: true }),
  signal('SLTL', 'large_trades', { value: 7.1, isTracked: true }),
  signal('SEMB', 'volume_spike', { value: 47.9, riskLevel: semb.level, riskReasons: semb.reasons, priceMove5dPct: -11 }),
  signal('SEMB', 'large_trades', { value: 12.8, riskLevel: semb.level, riskReasons: semb.reasons, priceMove5dPct: -11 }),
  signal('KCAB', 'volume_spike', { value: 13.9, riskLevel: kcab.level, riskReasons: kcab.reasons }),
  signal('SLTL', 'accumulation', {
    value: 2, isTracked: true, severity: 'medium',
    reason: 'Price rose on 4 of the last 5 days (2% in total) with 1.8x normal volume. Someone may be buying steadily.',
  }),
];

function digest(activity: DigestActivity[], date = DATE): string {
  return toPlainText(packMessages(buildDigestBlocks({ mode: 'evening', date, brief: null, holdings: [], watchlist: [], macroEvents: [], activity })).join('\n'));
}

describe('unusual activity', () => {
  it('shows one entry per stock, grouped by risk', () => {
    expect(digest(ACTIVITY)).toContain(
      [
        '🔍 Unusual activity today',
        '',
        'Your stocks',
        '• BOPL: 18x normal trading, price up 12% in 5 days. ⚠️ Small company, hard to sell quickly.',
        '• SLTL: 10x normal trading, much bigger trades than usual. Price up on 4 of the last 5 days, so someone may be buying steadily.',
        '',
        '🚨 Be careful: possible pump and dump',
        '• SEMB: 48x normal trading, much bigger trades than usual, price down 11% in 5 days, no news to explain it.',
        '',
        '👀 Worth a look',
        '• KCAB: 14x normal trading, no news to explain it. ⚠️ Hard to sell quickly.',
        '',
        'Not a buy signal. Check the news first.',
      ].join('\n'),
    );
  });

  it('keeps the pump-and-dump warning on a stock you own', () => {
    const text = digest([signal('SEMB', 'volume_spike', { value: 48, isTracked: true, riskLevel: semb.level, riskReasons: semb.reasons })]);
    expect(text).toContain('🚨 Possible pump and dump: small company, hard to sell quickly.');
  });

  it('explains a disclosure and does not call an older day today', () => {
    const text = digest([signal('ABC', 'disclosure_takeover', { label: 'Take-over / mandatory offer', reason: 'Someone offered to buy the company.' })], '2026-12-22');
    expect(text).toContain('🔍 New unusual activity');
    expect(text).toContain('• ABC: Take-over / mandatory offer. Someone offered to buy the company.');
  });

  it('is left out when nothing is new, and the bot reply uses the same wording', () => {
    expect(digest([])).not.toContain('nusual activity');
    expect(toPlainText(formatActivity(ACTIVITY.filter((item) => item.isTracked))).match(/SLTL/g)).toHaveLength(1);
  });
});

describe('activity already sent', () => {
  beforeEach(() => {
    sentRows.length = 0;
    upserted.length = 0;
    readError = null;
  });

  it('drops what an earlier digest covered and keeps the rest', async () => {
    const { markActivitySent, onlyUnsentActivity } = await import('@/lib/notify/activity');
    await markActivitySent(ACTIVITY.slice(0, 6), DATE);
    sentRows.push(...upserted);
    const left = await onlyUnsentActivity(ACTIVITY, '2026-12-22');
    expect(left.map((item) => item.type)).toEqual(['accumulation']);
  });

  it('shows everything when the list of sent rows cannot be read', async () => {
    const { onlyUnsentActivity } = await import('@/lib/notify/activity');
    readError = { message: 'down' };
    expect(await onlyUnsentActivity(ACTIVITY, DATE)).toHaveLength(ACTIVITY.length);
  });
});

describe('splitAction', () => {
  it('splits older advice and drops the repeated position', () => {
    expect(
      splitAction(
        'You hold 40 shares bought near Rs 82.44 (about +9% now). Keep holding, but do not add yet. Consider selling if the price closes below Rs. 88.9 on heavy volume.',
      ),
    ).toEqual({ action: 'Keep holding, but do not add yet.', why: null, sellIf: 'the price closes below Rs. 88.9 on heavy volume.' });
  });

  it('reads the order the AI is now asked for', () => {
    expect(splitAction("Keep your shares, but don't buy more yet. Why: The trend is up. Consider selling only if it drops below Rs 18.80.")).toEqual({
      action: "Keep your shares, but don't buy more yet.", why: 'The trend is up.', sellIf: 'it drops below Rs 18.80.',
    });
  });

  it('never loses advice it does not recognise', () => {
    for (const text of ['Sell half now if you need the cash.', 'You hold 40 shares, so wait.', 'You hold 40 shares.', 'Consider selling if it falls.']) {
      expect(splitAction(text)).toEqual({ action: text, why: null, sellIf: null });
    }
  });
});

describe('stock block', () => {
  const jkh = (overrides: Record<string, unknown> = {}) =>
    explainAnalysis({
      symbol: 'JKH.N0000', name: 'JOHN KEELLS HOLDINGS PLC', signal: 'HOLD', previousSignal: 'HOLD', confidence: 0.68, final_score: 18, quant_score: 17,
      action_for_holder: 'You hold 1,100 shares at an average cost of 23.58, down 17.3%. Hold for now. Consider selling only if the price breaks below 18.8.',
      action_for_new_buyer: 'Wait.', model: 'some-model', isHolding: true,
      inputs_snapshot: {
        price: { last_close: 19.5 }, indicators: { sma20: 18.79, sma50: 18.55 },
        your_position: { quantity: 1100, avg_cost: 23.58, unrealized_pnl_pct: -17.3 },
        computed_scores: { market_mood: -0.5, thresholds: { buy: 23, strongBuy: 53, sell: 17, strongSell: 47 } },
      },
      ...overrides,
    });

  it('starts with the answer and leaves the score out', () => {
    expect(toPlainText(stockBlock(jkh()))).toBe(
      [
        '⚪ JKH: HOLD · Rs 19.50',
        "📉 You're down 17.3% on your 1,100 shares (about Rs 4,488)",
        'Do: Hold for now.',
        'Why: The trend is up, but the whole market is weak.',
        'Consider selling if: the price breaks below 18.8.',
        'Close to BUY: needs 5 more points.',
        'Confidence: High',
      ].join('\n'),
    );
  });

  it('does not add reasons to long advice that already gives them', () => {
    const text = toPlainText(stockBlock(jkh({ action_for_holder: 'Hold for now: the profit jump supports recovery, but foreign selling and rising rates argue against adding.' })));
    expect(text).not.toContain('Why:');
  });

  it('marks a changed signal, and shows no position for a watchlist stock', () => {
    const text = toPlainText(stockBlock(jkh({ previousSignal: 'STRONG_BUY', isHolding: false })));
    expect(text).toContain('❗ ⚪ JKH: HOLD (was STRONG BUY) · Rs 19.50\nDo: Wait.');
  });

  it('escapes AI text for Telegram and bolds the labels', () => {
    expect(toTelegramHtml(stockBlock(jkh({ action_for_holder: 'Keep <all> & wait.' })))).toContain('<b>Do</b>: Keep &lt;all&gt; &amp; wait.');
  });

  it('gives confidence as one word and mentions only a near change', () => {
    expect([0.39, 0.55, 0.6].map(confidenceWord)).toEqual(['Low', 'Medium', 'High']);
    expect(closeToChange(9)).toBeNull();
    expect(closeToChange(19.6)).toBe('Close to BUY: needs 1 more point.');
    expect(closeToChange(-17)).toBe('Close to SELL: 3 more points down.');
    expect(closeToChange(25)).toBeNull();
  });
});
