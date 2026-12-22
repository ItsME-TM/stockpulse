// Tests: economy factors, sector exposure, analysis explanations and the Telegram digest.
import { describe, expect, it } from 'vitest';
import { MACRO_FACTORS, SECTOR, eventLabel, getFactor, normalizeSector } from '@/lib/macro/factors';
import { exposureLabel, sectorExposure } from '@/lib/macro/exposure';
import { confidenceDescription, explainAnalysis, scoreSentence, zoneDescription } from '@/lib/notify/explain';
import { buildDigestBlocks, packMessages, pickActivity, sortForDigest } from '@/lib/notify/digest';

const NOW = new Date('2026-11-24T06:00:00Z');

describe('macro factor catalogue', () => {
  it('has unique keys and only known sectors', () => {
    const keys = MACRO_FACTORS.map((factor) => factor.key);
    expect(new Set(keys).size).toBe(keys.length);
    const sectors = new Set(Object.values(SECTOR));
    for (const factor of MACRO_FACTORS) {
      for (const impact of factor.impacts) expect(sectors.has(impact.sector as any)).toBe(true);
    }
  });

  it('labels both directions', () => {
    expect(eventLabel('policy_rate', 1)).toBe('CBSL interest rate hike');
    expect(eventLabel('policy_rate', -1)).toBe('CBSL interest rate cut');
  });

  it('treats CSE spelling variants as the same sector', () => {
    expect(normalizeSector('Real Estate Management&Development')).toBe(normalizeSector(SECTOR.realEstate));
  });
});

describe('sectorExposure', () => {
  it('a rate hike is a headwind for finance companies', () => {
    const exposure = sectorExposure(SECTOR.diversifiedFinancials, [{ event_date: '2026-11-24', factor_key: 'policy_rate', direction: 1, title: 'OPR up' }], NOW);
    expect(exposure.score).toBeLessThan(0);
    expect(exposure.items[0].effect).toBe(-1);
  });

  it('a rate cut flips it into a tailwind', () => {
    const exposure = sectorExposure(SECTOR.diversifiedFinancials, [{ event_date: '2026-11-24', factor_key: 'policy_rate', direction: -1, title: 'OPR down' }], NOW);
    expect(exposure.score).toBeGreaterThan(0);
  });

  it('ignores old events and unknown sectors', () => {
    const oldEvent = [{ event_date: '2026-10-01', factor_key: 'policy_rate', direction: 1, title: 'old' }];
    expect(sectorExposure(SECTOR.diversifiedFinancials, oldEvent, NOW).items).toHaveLength(0);
    expect(sectorExposure('Unknown', oldEvent, NOW).score).toBe(0);
  });

  it('labels strength', () => {
    expect(exposureLabel(-3.2)).toBe('Strong headwind');
    expect(exposureLabel(0.4)).toBe('Neutral');
  });
});

const SNAPSHOT = {
  price: { last_close: 12.3, change_1d_pct: -2.1, change_20d_pct: -6.4, aspi_change_20d_pct: -3 },
  indicators: { sma20: 13, sma50: 13.5, rsi14: 38, macd: -0.2, macd_signal: -0.1, vol_ratio_20d: 1.1 },
  your_position: { quantity: 1000, avg_cost: 13.37, unrealized_pnl_pct: -8 },
  computed_scores: { technical_score: -40, news_score: -0.2, news_coverage: 1, market_mood: -0.5 },
  news_last_3_days: [{ title: 'Company profit falls' }],
  news_days_4_to_14: [],
  macro_exposure: { overall: 'Headwind', score: -2, events: ['- CBSL interest rate hike (2026-11-20): property loans get costlier'] },
};

function sampleExplanation(overrides: Record<string, unknown> = {}) {
  return explainAnalysis({
    symbol: 'EAST.N0000',
    name: 'East West Properties',
    signal: 'SELL',
    previousSignal: 'HOLD',
    confidence: 0.44,
    final_score: -32,
    quant_score: -35,
    action_for_holder: 'Consider reducing your position.',
    action_for_new_buyer: 'Wait.',
    model: 'some-model',
    inputs_snapshot: SNAPSHOT,
    isHolding: true,
    ...overrides,
  });
}

describe('explainAnalysis', () => {
  it('explains the signal in plain words', () => {
    const explanation = sampleExplanation();
    expect(explanation.changed).toBe(true);
    expect(explanation.priceLine).toContain('DOWN 8.0%');
    expect(explanation.reasons.some((reason) => reason.startsWith('Trend is DOWN'))).toBe(true);
    expect(explanation.reasons.some((reason) => reason.startsWith('Economy: headwind'))).toBe(true);
    expect(explanation.action).toBe('Consider reducing your position.');
  });

  it('breaks the score into parts that roughly add up', () => {
    const explanation = sampleExplanation();
    const total = explanation.scoreParts.reduce((sum, part) => sum + part.points, 0);
    expect(Math.abs(total - explanation.score)).toBeLessThanOrEqual(1);
    expect(scoreSentence(explanation)).toContain('chart trend -18');
  });

  it('uses a default action for quant-only rows', () => {
    expect(sampleExplanation({ model: 'quant-only' }).action).toContain('negative');
  });
});

describe('zoneDescription / confidenceDescription', () => {
  it('describes distance to the next zone', () => {
    expect(zoneDescription(5)).toContain('15 more points to become BUY');
    expect(zoneDescription(19.6)).toContain('HOLD zone');
    expect(zoneDescription(-24)).toContain('SELL zone');
  });

  it('explains low confidence and the news cap', () => {
    const text = confidenceDescription(0.3, 1);
    expect(text).toContain('weak hint');
    expect(text).toContain('capped at 50%');
  });
});

describe('digest', () => {
  it('puts changed signals first', () => {
    const hold = sampleExplanation({ signal: 'HOLD', previousSignal: 'HOLD', final_score: 0, quant_score: 0 });
    const changed = sampleExplanation();
    expect(sortForDigest([hold, changed])[0]).toBe(changed);
  });

  it('shows all tracked activity but only a few high market-wide flags', () => {
    const base = { key: 'k', type: 'volume_spike', tradeDate: '2026-11-24', name: 'x', label: 'Volume spike', reason: 'r', riskLevel: null, riskReasons: [] };
    const items = [
      { ...base, symbol: 'MINE', severity: 'medium', isTracked: true },
      ...Array.from({ length: 8 }, (_, index) => ({ ...base, symbol: `S${index}`, severity: 'high', isTracked: false })),
      { ...base, symbol: 'LOW', severity: 'medium', isTracked: false },
    ];
    const { shown, hiddenCount } = pickActivity(items);
    expect(shown[0].symbol).toBe('MINE');
    expect(shown).toHaveLength(6);
    expect(hiddenCount).toBe(3);
  });

  it('splits long digests into messages under the limit', () => {
    const holdings = Array.from({ length: 25 }, () => sampleExplanation());
    const blocks = buildDigestBlocks({ mode: 'evening', date: '2026-11-24', brief: null, holdings, watchlist: [], macroEvents: [], activity: [] });
    const messages = packMessages(blocks);
    expect(messages.length).toBeGreaterThan(1);
    for (const message of messages) expect(message.length).toBeLessThanOrEqual(3800);
    expect(messages.join('\n').match(/EAST: SELL/g)).toHaveLength(25);
  });

  it('factor lookup works for digest sector lists', () => {
    expect(getFactor('fuel_price')?.impacts.length).toBeGreaterThan(0);
  });
});
