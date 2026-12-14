// Tests: plain-word questions to the bot (which data goes to the AI) and the T-bill yield read from auction headlines.
import { describe, expect, it } from 'vitest';
import { BASE_COMMANDS, contextCommands, symbolCandidates } from '@/lib/telegram/ask-topics';
import { latestTbillReading, tbillRateFromTitle } from '@/lib/macro/tbill';
import { COMMANDS } from '@/lib/telegram/commands';

describe('questions to the bot', () => {
  it('always sends the basics and adds what the question is about', () => {
    expect(contextCommands('why did my portfolio fall today?')).toEqual(BASE_COMMANDS);
    const dividends = contextCommands('How are my dividends looking this year?');
    expect(dividends).toContain('income');
    expect(dividends.slice(0, BASE_COMMANDS.length)).toEqual(BASE_COMMANDS);
    expect(contextCommands('is oil hurting my stocks?')).toContain('world');
  });

  it('only ever uses read-only commands', () => {
    const everything = contextCommands('dividend results sector oil idea wealth goal director whale cheap breadth unusual stress group accuracy health');
    for (const name of ['buy', 'sell', 'dividend', 'undo']) expect(everything).not.toContain(name);
    for (const name of everything) expect(COMMANDS.some((command) => command.name === name)).toBe(true);
  });

  it('finds symbols, preferring words in capitals', () => {
    expect(symbolCandidates('Why did JKH fall more than HAYL?')).toEqual(['JKH', 'HAYL']);
    expect(symbolCandidates('what about SAMP.N0000')).toEqual(['SAMP.N0000']);
    expect(symbolCandidates('is the AI right about my CSE stocks?')).toEqual([]);
    expect(symbolCandidates('should i worry about comb')).toEqual(['WORRY', 'COMB']);
  });
});

describe('T-bill yield from headlines', () => {
  it('reads the new level, not the change', () => {
    expect(tbillRateFromTitle('364-day Bill weighted average increases by 16bps to 8.19%')).toBe(8.19);
    expect(tbillRateFromTitle('Weighted average yield on 364-day Bill dips 0.05% to 7.98%')).toBe(7.98);
    expect(tbillRateFromTitle('T-bill yields: 364-day at 8.05 per cent')).toBe(8.05);
  });

  it('does not mix up the tenors or misread other headlines', () => {
    expect(tbillRateFromTitle('T-Bill yields mixed: 364-day 8.1%, 91-day 7.6%')).toBe(8.1);
    expect(tbillRateFromTitle('91-day Bill yield falls to 7.5%')).toBeNull();
    expect(tbillRateFromTitle('JKH profit up 364% in Q2')).toBeNull();
    expect(tbillRateFromTitle('364-day Bill auction undersubscribed')).toBeNull();
  });

  it('takes the newest headline', () => {
    const reading = latestTbillReading([
      { title: '364-day Bill weighted average increases by 16bps to 8.19%', publishedAt: '2026-12-04T02:00:00Z' },
      { title: '364-day Bill weighted average eases to 8.11%', publishedAt: '2026-12-11T02:00:00Z' },
      { title: 'Rupee steady against the dollar', publishedAt: '2026-12-12T02:00:00Z' },
    ]);
    expect(reading?.ratePct).toBe(8.11);
  });
});
