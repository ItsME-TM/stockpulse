// Rule-based news matching (no LLM): which stocks does an article mention, and is it market news?

export interface MatchableStock {
  id: number;
  symbol: string;
  name: string;
  aliases: string[];
}

export interface StockMatch {
  stockId: number;
  matchType: 'symbol' | 'alias';
  relevance: number;
}

export const MARKET_KEYWORDS = [
  'cbsl',
  'central bank',
  'aspi',
  's&p sl20',
  'policy rate',
  'imf',
  'budget',
  'rupee',
  'treasury',
  'inflation',
  'election',
  'colombo stock exchange',
  'cse ',
  'tax',
  'interest rate',
  'exchange rate',
  'forex',
  'tourist arrivals',
  'debt restructuring',
  // macro factors (lib/macro/factors.ts) so these articles reach the summarizer
  'fuel price',
  'cpc',
  'electricity tariff',
  'pucsl',
  'gsp',
  'tariff',
  'tea auction',
  'remittance',
  'credit rating',
  'fitch',
  "moody's",
  'minimum wage',
  ' vat', // leading space: plain 'vat' also matches 'private', 'elevated' ...
  'sscl',
  'flood',
  'cyclone',
  'drought',
  'foreign reserves',
  'gdp',
  'oil price',
];

const TITLE_RELEVANCE = 1.0;
const BODY_RELEVANCE = 0.6;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWord(text: string, term: string): boolean {
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegex(term.toLowerCase())}([^a-z0-9]|$)`);
  return pattern.test(text);
}

// "JKH.N0000" -> "JKH"
export function shortSymbol(symbol: string): string {
  return symbol.split('.')[0];
}

export function matchStocks(title: string, body: string | null, stocks: MatchableStock[]): StockMatch[] {
  const lowerTitle = title.toLowerCase();
  const lowerBody = (body ?? '').toLowerCase();
  const matches: StockMatch[] = [];

  for (const stock of stocks) {
    const symbolTerm = shortSymbol(stock.symbol);
    const aliasTerms = [stock.name, ...stock.aliases].filter((term) => term.length >= 3);

    let best: StockMatch | null = null;

    // Short ticker symbols (e.g. "JKH") are matched case-sensitively in the original title to avoid noise.
    const symbolInTitle = new RegExp(`(^|[^A-Za-z0-9])${escapeRegex(symbolTerm)}([^A-Za-z0-9]|$)`).test(title);
    if (symbolInTitle) best = { stockId: stock.id, matchType: 'symbol', relevance: TITLE_RELEVANCE };

    for (const term of aliasTerms) {
      if (containsWord(lowerTitle, term)) {
        best = { stockId: stock.id, matchType: 'alias', relevance: TITLE_RELEVANCE };
        break;
      }
      if (!best && containsWord(lowerBody, term)) {
        best = { stockId: stock.id, matchType: 'alias', relevance: BODY_RELEVANCE };
      }
    }

    if (best) matches.push(best);
  }
  return matches;
}

export function looksLikeMarketNews(title: string, body: string | null): boolean {
  const text = `${title} ${body ?? ''}`.toLowerCase() + ' ';
  return MARKET_KEYWORDS.some((keyword) => text.includes(keyword));
}
