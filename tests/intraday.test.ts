// Tests: live price alerts (stops, targets, big moves) and their messages.
import { describe, expect, it } from 'vitest';
import { alertMessage, currentPlans, findIntradayAlerts, isTradingTime, LivePrice } from '@/lib/alerts/intraday';
import { checkRules, RuleRow } from '@/lib/rules/rules';
import { minutesOfDaySLT } from '@/lib/dates';

const JKH = 1;
const COMB = 2;
const HAYL = 3;

function live(entries: [number, number, number | null][]): Map<number, LivePrice> {
  return new Map(entries.map(([stockId, price, changePct]) => [stockId, { price, changePct }]));
}

const RULES: RuleRow[] = [
  { id: 10, kind: 'price_below', threshold: 18, stockId: JKH, symbol: 'JKH.N0000', note: null },
  { id: 11, kind: 'price_above', threshold: 150, stockId: COMB, symbol: 'COMB.N0000', note: null },
  { id: 12, kind: 'max_stock_pct', threshold: 20, stockId: null, symbol: null, note: null }, // not a price rule: ignored intraday
];

describe('trading hours', () => {
  it('knows the CSE session in Sri Lanka time', () => {
    expect(minutesOfDaySLT(new Date('2026-11-25T04:00:00Z'))).toBe(570); // 09:30 SLT
    expect(isTradingTime(570)).toBe(true);
    expect(isTradingTime(14 * 60 + 30)).toBe(true);
    expect(isTradingTime(9 * 60)).toBe(false);
    expect(isTradingTime(15 * 60)).toBe(false);
  });
});

describe('intraday alerts', () => {
  it('fires price rules on live prices only', () => {
    const alerts = findIntradayAlerts({ rules: RULES, planned: [], held: [], live: live([[JKH, 17.9, -1], [COMB, 149, 0.5]]) });
    expect(alerts).toEqual([{ key: 'rule:10', message: 'JKH is at Rs 17.90, at or below your alert of Rs 18.00.' }]);
  });

  it('fires the journal stop and target', () => {
    const planned = [
      { stockId: JKH, symbol: 'JKH.N0000', stopPrice: 18, targetPrice: 25 },
      { stockId: COMB, symbol: 'COMB.N0000', stopPrice: 120, targetPrice: 150 },
    ];
    const alerts = findIntradayAlerts({ rules: [], planned, held: [], live: live([[JKH, 17.5, -2], [COMB, 151, 1]]) });
    expect(alerts.map((alert) => alert.key)).toEqual(['stop:1:18', 'target:2:150']);
    expect(alerts[0].message).toContain('the price you said would prove you wrong');
  });

  it('flags big moves in held stocks with the gain vs cost', () => {
    const held = [
      { stockId: HAYL, symbol: 'HAYL.N0000', avgCost: 100 },
      { stockId: JKH, symbol: 'JKH.N0000', avgCost: 20 },
    ];
    const alerts = findIntradayAlerts({ rules: [], planned: [], held, live: live([[HAYL, 94, -6.2], [JKH, 20.5, 2]]) });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].key).toBe('move:3:down');
    expect(alerts[0].message).toBe('HAYL is down 6.2% today at Rs 94.00 (-6.0% vs what you paid). Check the news before you react.');
  });

  it('uses the newest plan of each stock still held', () => {
    const buys = [
      { stockId: JKH, symbol: 'JKH.N0000', tradeDate: '2026-01-10', stopPrice: 15, targetPrice: null },
      { stockId: JKH, symbol: 'JKH.N0000', tradeDate: '2026-06-10', stopPrice: 18, targetPrice: 25 },
      { stockId: COMB, symbol: 'COMB.N0000', tradeDate: '2026-06-10', stopPrice: 100, targetPrice: null }, // sold already
    ];
    expect(currentPlans(buys, new Set([JKH]))).toEqual([{ stockId: JKH, symbol: 'JKH.N0000', stopPrice: 18, targetPrice: 25 }]);
  });

  it('keeps the evening rule check unchanged', () => {
    const risk = { positions: [], sectors: [], beta: null } as any;
    const checks = checkRules(RULES.slice(0, 2), risk, new Map([[JKH, 17], [COMB, 151]]));
    expect(checks.map((check) => check.breaches.length)).toEqual([1, 1]);
  });

  it('writes one message', () => {
    const text = alertMessage([{ key: 'rule:10', message: 'JKH is at Rs 17.90.' }]);
    expect(text).toBe('⏰ During trading\n• JKH is at Rs 17.90.\nActed on it? Record it here: /sell SYMBOL SHARES PRICE (or /buy). Live CSE prices. Not financial advice.');
  });
});
