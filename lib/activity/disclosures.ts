// Rule-based reading of CSE announcement titles: which ones hint that a big buyer/seller is involved.
import { Severity } from './detect';

export type DisclosureType =
  | 'director_dealing'
  | 'major_shareholding'
  | 'takeover'
  | 'cse_price_query'
  | 'trading_halt'
  | 'rights_issue'
  | 'private_placement'
  | 'buyback';

export interface DisclosureMatch {
  type: DisclosureType;
  severity: Severity;
  label: string;
  meaning: string;
}

interface DisclosureRule extends DisclosureMatch {
  pattern: RegExp;
}

// Order matters: the first matching rule wins.
const RULES: DisclosureRule[] = [
  {
    pattern: /mandatory offer|take-?over|voluntary offer/i,
    type: 'takeover',
    severity: 'high',
    label: 'Take-over / mandatory offer',
    meaning: 'Someone passed 30% ownership or offered to buy the company. Offers are often above the market price.',
  },
  {
    pattern: /unusual|clarification on (the )?(price|trading)|price movement/i,
    type: 'cse_price_query',
    severity: 'high',
    label: 'CSE asked about unusual trading',
    meaning: 'The exchange noticed an odd price or volume move and asked the company to explain it.',
  },
  {
    pattern: /trading (halt|suspen)|suspension of trading|halt(ed)? trading/i,
    type: 'trading_halt',
    severity: 'high',
    label: 'Trading halted',
    meaning: 'Trading was stopped, usually just before important news.',
  },
  {
    pattern: /major shareholding|substantial shareholding|acquisition of shares|disposal of shares|change in shareholding/i,
    type: 'major_shareholding',
    severity: 'high',
    label: 'Big shareholder change (5%+)',
    meaning: 'An investor crossed the 5% ownership line (buying or selling). This is how big investors entering a stock show up.',
  },
  {
    pattern: /dealings? by directors?|directors?'? dealings?/i,
    type: 'director_dealing',
    severity: 'medium',
    label: 'Director bought or sold shares',
    meaning: 'A director traded the company\'s shares. Directors know the business best, so buying is often a confidence sign.',
  },
  {
    pattern: /rights issue/i,
    type: 'rights_issue',
    severity: 'medium',
    label: 'Rights issue',
    meaning: 'The company wants more money from shareholders. The price often dips until the plan is clear.',
  },
  {
    pattern: /private placement/i,
    type: 'private_placement',
    severity: 'medium',
    label: 'Private placement',
    meaning: 'New shares sold directly to selected investors, often a strategic investor coming in.',
  },
  {
    pattern: /buy-?back|repurchase of shares/i,
    type: 'buyback',
    severity: 'medium',
    label: 'Share buy-back',
    meaning: 'The company is buying its own shares, which usually supports the price.',
  },
];

export function classifyDisclosure(title: string): DisclosureMatch | null {
  const rule = RULES.find((candidate) => candidate.pattern.test(title));
  if (!rule) return null;
  const { pattern: _pattern, ...match } = rule;
  return match;
}

export interface NamedStock {
  id: number;
  symbol: string;
  name: string;
}

function normalizeName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Titles look like "SYMBOL.N0000: COMPANY PLC: CATEGORY ..." or "COMPANY PLC: CATEGORY ...".
export function findAnnouncedStock(title: string, stocks: NamedStock[]): NamedStock | null {
  const parts = title.split(':').map((part) => part.trim());
  const bySymbol = new Map(stocks.map((stock) => [stock.symbol.toUpperCase(), stock]));
  const byName = new Map(stocks.map((stock) => [normalizeName(stock.name), stock]));

  for (const part of parts.slice(0, 2)) {
    const symbolHit = bySymbol.get(part.toUpperCase());
    if (symbolHit) return symbolHit;
    const nameHit = byName.get(normalizeName(part));
    if (nameHit) return nameHit;
  }
  return null;
}
