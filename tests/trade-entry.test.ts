// Tests: recording trades from Telegram (/buy, /sell, /dividend).
import { describe, expect, it } from 'vitest';
import { parseTradeCommand, typicalFees } from '@/lib/telegram/trades';
import { COMMANDS, parseCommand } from '@/lib/telegram/commands';
import { parseSide, parseTradeDate, parseTradesCsv, planImport } from '@/lib/portfolio/trades-csv';
import { guessTone } from '@/lib/ui/flash';

describe('trades from Telegram', () => {
  it('keeps the reason as typed', () => {
    const command = parseCommand('/buy jkh 1,000 18.50 stop 16 target 25 Cheap vs peers')!;
    expect(command.args[0]).toBe('JKH');
    expect(command.rawArgs.slice(-3)).toEqual(['Cheap', 'vs', 'peers']);
    const parsed = parseTradeCommand('buy', command.rawArgs);
    expect(parsed).toEqual({
      ok: true,
      trade: { kind: 'buy', symbol: 'JKH', quantity: 1000, price: 18.5, fees: typicalFees(1000, 18.5), stopPrice: 16, targetPrice: 25, reason: 'Cheap vs peers' },
    });
    expect(typicalFees(1000, 18.5)).toBe(207);
  });

  it('checks the numbers and the stop / target', () => {
    expect(parseTradeCommand('sell', ['JKH', '500']).ok).toBe(false);
    expect(parseTradeCommand('buy', ['JKH', '100', '20', 'stop', '21'])).toEqual({ ok: false, message: 'The stop must be below the price you paid.' });
    expect(parseTradeCommand('dividend', ['MELS', 'Rs2,750'])).toMatchObject({ ok: true, trade: { kind: 'dividend', symbol: 'MELS', amount: 2750 } });
    expect(parseTradeCommand('buy', []).ok).toBe(false);
  });

  it('lists the new commands', () => {
    for (const name of ['buy', 'sell', 'dividend', 'undo']) expect(COMMANDS.some((command) => command.name === name)).toBe(true);
  });
});

describe('trade history import', () => {
  it('reads Sri Lankan date styles and buy/sell words', () => {
    expect(parseTradeDate('2026-11-05')).toBe('2026-11-05');
    expect(parseTradeDate('05/11/2026')).toBe('2026-11-05');
    expect(parseTradeDate('5-Nov-2026')).toBe('2026-11-05');
    expect(parseTradeDate('yesterday')).toBeNull();
    expect(parseSide('B')).toBe('buy');
    expect(parseSide('Purchase')).toBe('buy');
    expect(parseSide('Sale')).toBe('sell');
    expect(parseSide('?')).toBeNull();
  });

  it('works out fees from the net amount, or uses the usual rate', () => {
    const csv = [
      'Trade Date,Security,Buy/Sell,Quantity,Price,Net Amount',
      '05/11/2026,JKH.N0000,B,1000,18.50,"18,707.20"',
      '06/11/2026,COMB,S,100,120,',
      'bad,row,,,,',
    ].join('\n');
    const result = parseTradesCsv(csv);
    expect(result.errors).toEqual(['Row 4: could not read the date, symbol, buy/sell, quantity or price']);
    expect(result.trades[0]).toMatchObject({ tradeDate: '2026-11-05', symbol: 'JKH.N0000', kind: 'buy', quantity: 1000, price: 18.5, feesGuessed: false });
    expect(result.trades[0].fees).toBeCloseTo(207.2, 6);
    expect(result.trades[1]).toMatchObject({ kind: 'sell', fees: typicalFees(100, 120), feesGuessed: true });
  });

  it('skips trades from before tracking, duplicates and unknown symbols, oldest first', () => {
    const trades = parseTradesCsv(
      [
        'date,symbol,side,qty,price',
        '2026-11-10,JKH,buy,100,20',
        '2026-11-01,JKH,buy,50,19', // before tracking
        '2026-11-08,JKH,buy,10,21', // already recorded
        '2026-11-09,NOPE,buy,10,5',
        '2026-11-09,JKH,sell,30,20.5',
      ].join('\n'),
    ).trades;
    const stocks = new Map([['JKH', { id: 1, symbol: 'JKH.N0000' }]]);
    const plan = planImport(trades, (symbol) => stocks.get(symbol), [{ stockId: 1, tradeDate: '2026-11-08', kind: 'buy', quantity: 10, price: 21 }], '2026-11-05');
    expect(plan.toAdd.map((trade) => `${trade.tradeDate} ${trade.kind}`)).toEqual(['2026-11-09 sell', '2026-11-10 buy']);
    expect(plan).toMatchObject({ alreadyRecorded: 1, beforeTracking: 1, unknownSymbols: ['NOPE'] });
  });

  it('reports a clean import in the success colour', () => {
    expect(guessTone('3 trades added. 1 duplicates skipped. 2 from before tracking started skipped (they are in your starting positions).')).toBe('success');
  });
});
