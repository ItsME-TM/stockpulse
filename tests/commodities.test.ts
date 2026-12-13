import { describe, expect, it } from 'vitest';
import { COMMODITIES, getCommodity } from '@/lib/commodities/catalogue';
import { commodityTrend, PricePoint, sectorEffects, stockCommodityEffect, trendSentence } from '@/lib/commodities/trend';
import { findImpact, getFactor, normalizeSector, SECTOR } from '@/lib/macro/factors';
import { stockExposure } from '@/lib/macro/exposure';
import { parseChartReply } from '@/lib/sources/yahoo';

// 21 points: 100 for 20 days, then `last` (so the 20-day change is last - 100 percent).
function history(last: number): PricePoint[] {
  const points = Array.from({ length: 20 }, (_, index) => ({ date: `2026-10-${String(index + 1).padStart(2, '0')}`, close: 100 }));
  return [...points, { date: '2026-11-01', close: last }];
}

const brent = getCommodity('brent')!;
const propane = getCommodity('propane')!;
const usdLkr = getCommodity('usd_lkr')!;

describe('commodity catalogue', () => {
  it('links only to factors that exist', () => {
    for (const commodity of COMMODITIES) {
      if (commodity.factorKey) expect(getFactor(commodity.factorKey)).toBeDefined();
    }
  });

  it('shows the gas cost of a 12.5 kg cylinder in rupees', () => {
    // 1 USD per gallon / 1.93 kg per gallon x 12.5 kg x Rs 300 = about Rs 1,943
    expect(propane.localView?.(1, 300)).toContain('Rs 1,943');
  });
});

describe('commodityTrend', () => {
  it('calls an 8% oil rise "rising" and a 3% move steady', () => {
    expect(commodityTrend(brent, history(108)).direction).toBe(1);
    expect(commodityTrend(brent, history(103)).direction).toBe(0);
    expect(commodityTrend(brent, history(90)).direction).toBe(-1);
  });

  it('uses a smaller threshold for the rupee', () => {
    expect(commodityTrend(usdLkr, history(102.5)).direction).toBe(1);
  });

  it('handles empty history', () => {
    const trend = commodityTrend(brent, []);
    expect(trend.latest).toBeNull();
    expect(trend.direction).toBe(0);
    expect(trendSentence(trend)).toContain('not enough');
  });
});

describe('stock effects', () => {
  const oilUp = commodityTrend(brent, history(110));
  const gasUp = commodityTrend(propane, history(115));

  it('rising oil hurts transport', () => {
    const effect = stockCommodityEffect('EXPO.N0000', SECTOR.transport, [oilUp]);
    expect(effect.score).toBeLessThan(0);
    expect(effect.items[0].why).toBe('fuel costs rise');
  });

  it('Laugfs Gas gets its own LP gas impact, not the Energy sector one', () => {
    const effect = stockCommodityEffect('LGL.N0000', SECTOR.energy, [gasUp]);
    expect(effect.items[0].strength).toBe(3);
    expect(effect.label).toBe('Strong headwind');
  });

  it('Lanka IOC ignores LP gas and gains from local fuel price hikes', () => {
    expect(stockCommodityEffect('LIOC.N0000', SECTOR.energy, [gasUp]).items).toHaveLength(0);
    expect(findImpact('fuel_price', SECTOR.energy, 'LIOC.N0000')?.effect).toBe(1);
    expect(findImpact('fuel_price', SECTOR.energy, 'LGL.N0000')).toBeUndefined();
  });

  it('steady prices affect nobody', () => {
    const steady = commodityTrend(brent, history(101));
    expect(stockCommodityEffect('EXPO.N0000', SECTOR.transport, [steady]).items).toHaveLength(0);
    expect(sectorEffects(steady)).toHaveLength(0);
  });

  it('economy events also use the company override', () => {
    const events = [{ event_date: '2026-11-24', factor_key: 'price_controls', direction: 1, title: 'Gas price cap' }];
    const exposure = stockExposure('LGL.N0000', SECTOR.energy, events, new Date('2026-11-24T06:00:00Z'));
    expect(exposure.items[0].strength).toBe(3);
  });
});

describe('sector names', () => {
  it('treats CSE "Power and Energy" as Utilities', () => {
    expect(normalizeSector('Power and Energy')).toBe(normalizeSector(SECTOR.utilities));
  });
});

describe('parseChartReply', () => {
  it('turns a Yahoo reply into dated closes and skips empty days', () => {
    const reply = {
      chart: {
        result: [
          {
            meta: { gmtoffset: -18000 },
            timestamp: [1795064400, 1795150800, 1795410000],
            indicators: { quote: [{ close: [91.98, null, 89.37] }] },
          },
        ],
      },
    };
    const closes = parseChartReply(reply);
    expect(closes).toHaveLength(2);
    expect(closes[0]).toEqual({ date: '2026-11-19', close: 91.98 });
  });

  it('returns nothing for an error reply', () => {
    expect(parseChartReply({ chart: { result: null, error: { code: 'Not Found' } } })).toEqual([]);
  });
});

describe('historyRange', () => {
  it('loads two years when there is less than a year saved, or on request', async () => {
    const { historyRange } = await import('@/lib/commodities/history');
    expect(historyRange(null, '2026-12-13')).toBe('2y');
    expect(historyRange('2026-09-01', '2026-12-13')).toBe('2y');
    expect(historyRange('2025-12-01', '2026-12-13')).toBe('3mo');
    expect(historyRange('2025-12-01', '2026-12-13', true)).toBe('2y');
  });
});
