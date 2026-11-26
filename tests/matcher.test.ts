// Tests: linking news to stocks, market-news detection, hashing and LLM JSON extraction.
import { describe, expect, it } from 'vitest';
import { looksLikeMarketNews, matchStocks } from '@/lib/matching/matcher';
import { contentHash, normalizeUrl } from '@/lib/scraping/hash';
import { extractJson } from '@/lib/llm/openrouter';

const stocks = [
  { id: 1, symbol: 'JKH.N0000', name: 'John Keells Holdings PLC', aliases: ['John Keells', 'Keells'] },
  { id: 2, symbol: 'COMB.N0000', name: 'Commercial Bank of Ceylon PLC', aliases: ['ComBank'] },
];

describe('matchStocks', () => {
  it('matches by alias in the title with full relevance', () => {
    const matches = matchStocks('John Keells posts record profit', null, stocks);
    expect(matches).toEqual([{ stockId: 1, matchType: 'alias', relevance: 1 }]);
  });

  it('matches by ticker symbol', () => {
    expect(matchStocks('JKH shares jump', null, stocks)[0].stockId).toBe(1);
  });

  it('gives lower relevance to a body-only mention', () => {
    const matches = matchStocks('Banking sector update', 'ComBank raised deposit rates', stocks);
    expect(matches[0]).toMatchObject({ stockId: 2, relevance: 0.6 });
  });

  it('does not match unrelated text', () => {
    expect(matchStocks('Weather forecast for Colombo', null, stocks)).toEqual([]);
  });
});

describe('looksLikeMarketNews', () => {
  it('detects market keywords', () => {
    expect(looksLikeMarketNews('CBSL holds policy rate', null)).toBe(true);
    expect(looksLikeMarketNews('Cricket final tonight', null)).toBe(false);
  });
});

describe('hashing', () => {
  it('strips tracking params when normalizing URLs', () => {
    expect(normalizeUrl('https://Example.com/a?utm_source=x#top')).toBe('https://example.com/a');
  });

  it('gives the same content hash for the same story from different outlets', () => {
    expect(contentHash('CBSL holds rates - EconomyNext')).toBe(contentHash('CBSL holds rates - Daily FT'));
  });
});

describe('extractJson', () => {
  it('parses fenced JSON', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('parses JSON with surrounding text', () => {
    expect(extractJson('Here you go: {"a":1} done')).toEqual({ a: 1 });
  });
});
