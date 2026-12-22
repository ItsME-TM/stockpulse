// Unusual activity in plain words: one entry per stock, the main facts first, warnings only where they matter. Pure.
import { LIGHT_TRADING_REASON, LITTLE_TRADING_REASON, NO_NEWS_REASON, SMALL_COMPANY_REASON, VERY_SMALL_COMPANY_REASON } from '@/lib/activity/risk';
import { bold } from '@/lib/telegram/layout';
import type { DigestActivity } from './digest';

const NOTABLE_MOVE_PCT = 10;
const MUCH_BIGGER_TRADES = 6; // times the usual trade size

// The stored risk reasons that say something about the company, in a few words. The price move and the missing news
// are said with the other facts instead.
const RISK_WORDS: Record<string, string> = {
  [VERY_SMALL_COMPANY_REASON]: 'very small company',
  [SMALL_COMPANY_REASON]: 'small company',
  [LITTLE_TRADING_REASON]: 'hard to sell quickly',
  [LIGHT_TRADING_REASON]: 'light trading',
};

export interface StockActivity {
  symbol: string;
  isTracked: boolean;
  isHigh: boolean; // at least one strong signal
  riskLevel: string | null;
  riskReasons: string[];
  priceMove5dPct: number | null;
  signals: DigestActivity[];
}

const RISK_RANK: Record<string, number> = { low: 1, medium: 2, high: 3 };

function riskRank(level: string | null): number {
  return level ? RISK_RANK[level] ?? 0 : 0;
}

// One entry per stock, in the order the stocks first appear, with the most serious risk of its signals.
export function groupByStock(activity: DigestActivity[]): StockActivity[] {
  const groups = new Map<string, StockActivity>();
  for (const signal of activity) {
    let group = groups.get(signal.symbol);
    if (!group) {
      group = { symbol: signal.symbol, isTracked: signal.isTracked, isHigh: false, riskLevel: null, riskReasons: [], priceMove5dPct: null, signals: [] };
      groups.set(signal.symbol, group);
    }
    group.signals.push(signal);
    group.isHigh ||= signal.severity === 'high';
    group.priceMove5dPct ??= signal.priceMove5dPct ?? null;
    if (riskRank(signal.riskLevel) > riskRank(group.riskLevel)) {
      group.riskLevel = signal.riskLevel;
      group.riskReasons = signal.riskReasons;
    }
  }
  return Array.from(groups.values());
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function signalWords(signal: DigestActivity): string {
  const value = signal.value ?? null;
  switch (signal.type) {
    case 'volume_spike':
      return value === null ? 'far more trading than normal' : `${Math.round(value)}x normal trading`;
    case 'large_trades':
      return value !== null && value >= MUCH_BIGGER_TRADES ? 'much bigger trades than usual' : 'bigger trades than usual';
    case 'breakout': {
      const days = signal.reason.match(/last (\d+) days/)?.[1];
      return days ? `highest price in ${days} trading days` : 'new high price';
    }
    default:
      return signal.label;
  }
}

const FACT_ORDER = ['volume_spike', 'large_trades', 'breakout'];

// "10x normal trading, much bigger trades than usual. Price up on 4 of the last 5 days, so someone may be buying steadily."
export function activityFacts(group: StockActivity): string {
  const facts = FACT_ORDER.flatMap((type) => group.signals.filter((signal) => signal.type === type)).map(signalWords);
  const move = group.priceMove5dPct;
  if (move !== null && Math.abs(move) >= NOTABLE_MOVE_PCT) facts.push(`price ${move > 0 ? 'up' : 'down'} ${Math.round(Math.abs(move))}% in 5 days`);
  if (group.riskReasons.includes(NO_NEWS_REASON)) facts.push('no news to explain it');

  const sentences = facts.length > 0 ? [`${capitalise(facts.join(', '))}.`] : [];
  for (const signal of group.signals) {
    if (FACT_ORDER.includes(signal.type)) continue;
    if (signal.type === 'accumulation') {
      const days = signal.reason.match(/rose on (\d+) of the last (\d+) days/);
      sentences.push(days ? `Price up on ${days[1]} of the last ${days[2]} days, so someone may be buying steadily.` : 'Someone may be buying steadily.');
    } else {
      // An official disclosure: what was announced and what it means.
      sentences.push([`${signal.label}.`, signal.reason].filter(Boolean).join(' '));
    }
  }
  return sentences.join(' ');
}

function companyRisks(group: StockActivity): string {
  return group.riskReasons.flatMap((reason) => RISK_WORDS[reason] ?? []).join(', ');
}

// inRiskGroup: the entry sits under the pump-and-dump heading, which already gives the warning.
export function activityEntry(group: StockActivity, inRiskGroup = false): string {
  const facts = `${bold(group.symbol)}: ${activityFacts(group)}`;
  if (inRiskGroup) return facts;
  const risks = companyRisks(group);
  if (group.riskLevel === 'high') return `${facts} 🚨 Possible pump and dump${risks ? `: ${risks}` : ''}.`;
  if (group.riskLevel === 'medium' && risks) return `${facts} ⚠️ ${capitalise(risks)}.`;
  return facts;
}
