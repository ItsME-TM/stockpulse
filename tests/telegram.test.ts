// Tests: Telegram command parsing and replies.
import { describe, expect, it } from 'vitest';
import { COMMANDS, helpText, isKnownCommand, parseCommand } from '@/lib/telegram/commands';
import { formatPerformance, formatPortfolio, formatScreenerList, formatStressList } from '@/lib/telegram/format';
import { analysePortfolio } from '@/lib/risk/portfolio';
import { runScenario, SCENARIOS } from '@/lib/risk/scenarios';
import { buildScreenerRow } from '@/lib/fundamentals/screener';
import { toPlainText } from '@/lib/telegram/layout';

describe('commands', () => {
  it('parses commands, bot mentions and arguments', () => {
    expect(parseCommand('/stock@StockPulseBot jkh')).toEqual({ name: 'stock', args: ['JKH'], rawArgs: ['jkh'] });
    expect(parseCommand('/PORTFOLIO')).toEqual({ name: 'portfolio', args: [], rawArgs: [] });
    expect(parseCommand('/start')?.name).toBe('help');
    expect(parseCommand('hello')).toBeNull();
    expect(parseCommand(undefined)).toBeNull();
  });

  it('uses names Telegram accepts and lists every command in /help', () => {
    for (const command of COMMANDS) {
      expect(command.name).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(command.description.length).toBeLessThanOrEqual(256);
      expect(helpText()).toContain(`/${command.name}`);
    }
    expect(isKnownCommand('risk')).toBe(true);
    expect(isKnownCommand('screen-summary')).toBe(false);
  });
});

describe('replies', () => {
  it('sums up the portfolio with profit and loss', () => {
    const text = toPlainText(formatPortfolio([
      { symbol: 'JKH.N0000', quantity: 100, avgCost: 20, price: 18.5, changePct: -0.5, signal: 'HOLD' },
      { symbol: 'COMB.N0000', quantity: 10, avgCost: 100, price: 213.5, changePct: 0.2, signal: null },
    ]));
    expect(text).toContain('▸ JKH\n   Rs 18.50 · ▼ -0.50% today');
    expect(text).toContain('HOLD');
    expect(text).toContain('no signal yet');
    expect(text).toContain('Total: Rs 3,985');
    expect(formatPortfolio([])).toContain('No holdings yet');
  });

  it('lists every stress scenario with a key to ask for details', () => {
    const risk = analysePortfolio([
      { stockId: 1, symbol: 'AAA.N0000', name: 'A', sector: 'Banks', quantity: 100, avgCost: 10, price: 10, beta: 1, avgDailyVolume: 1000 },
    ]);
    const text = toPlainText(formatStressList(SCENARIOS.map((scenario) => runScenario(scenario, risk.positions))));
    for (const scenario of SCENARIOS) expect(text).toContain(`▸ ${scenario.label}\n`);
    for (const scenario of SCENARIOS) expect(text).toContain(`/stress ${scenario.key}`);
  });

  it('explains when tracking has not started', () => {
    expect(formatPerformance(null)).toContain('Start tracking');
  });

  it('numbers screener lists and handles an empty one', () => {
    const row = buildScreenerRow(
      { id: 1, symbol: 'AAA.N0000', name: 'A', sector: 'Banks', board: null, stats: { last_price: 10 }, fundamentals: null, ratios: null },
      '2026-11-24',
    );
    expect(toPlainText(formatScreenerList('Cheap', [row], () => 'P/E 5'))).toContain('1. AAA\n   P/E 5');
    expect(formatScreenerList('Cheap', [], () => '')).toContain('Nothing matches');
  });
});
