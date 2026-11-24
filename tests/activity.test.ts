import { describe, expect, it } from 'vitest';
import { accumulation, breakout, detectActivity, largeTrades, volumeSpike } from '@/lib/activity/detect';
import { assessManipulationRisk } from '@/lib/activity/risk';
import { classifyDisclosure, findAnnouncedStock } from '@/lib/activity/disclosures';
import { announcementFromRow } from '@/lib/sources/cse';
import { DailyBar } from '@/lib/db/history';

// 20 calm days: price 100, 10,000 shares, Rs 1.5 mn turnover, 50 trades.
function calmBars(count = 20): DailyBar[] {
  return Array.from({ length: count }, (_, index) => ({
    trade_date: `2026-10-${String(index + 1).padStart(2, '0')}`,
    close: 100,
    volume: 10_000,
    turnover: 1_500_000,
    trades: 50,
  }));
}

function withToday(bars: DailyBar[], today: Partial<DailyBar>): DailyBar[] {
  return [...bars, { trade_date: '2026-11-01', close: 100, volume: 10_000, turnover: 1_500_000, trades: 50, ...today }];
}

describe('volumeSpike', () => {
  it('ignores a normal day', () => {
    expect(volumeSpike(withToday(calmBars(), {}))).toBeNull();
  });

  it('flags 5x volume as high', () => {
    const finding = volumeSpike(withToday(calmBars(), { volume: 50_000, turnover: 7_500_000 }));
    expect(finding?.severity).toBe('high');
    expect(finding?.value).toBe(5);
  });

  it('ignores spikes with tiny turnover', () => {
    expect(volumeSpike(withToday(calmBars(), { volume: 50_000, turnover: 200_000 }))).toBeNull();
  });
});

describe('largeTrades', () => {
  it('flags few, very big trades', () => {
    // Normal: Rs 30,000 per trade. Today: Rs 9 mn over 10 trades = Rs 900,000 per trade (30x).
    const finding = largeTrades(withToday(calmBars(), { turnover: 9_000_000, trades: 10 }));
    expect(finding?.severity).toBe('high');
  });
});

describe('breakout', () => {
  it('flags a close above the 20-day high on strong volume', () => {
    const finding = breakout(withToday(calmBars(), { close: 110, volume: 30_000, turnover: 3_300_000 }));
    expect(finding?.type).toBe('breakout');
    expect(finding?.baseline).toBe(100);
  });

  it('needs volume to confirm', () => {
    expect(breakout(withToday(calmBars(), { close: 110 }))).toBeNull();
  });
});

describe('accumulation', () => {
  it('flags steady rises on higher volume', () => {
    const bars = calmBars(20);
    const rising = [101, 102, 104, 106, 112].map((close, index) => ({
      trade_date: `2026-11-0${index + 1}`,
      close,
      volume: 20_000,
      turnover: 2_000_000,
      trades: 60,
    }));
    const finding = accumulation([...bars, ...rising]);
    expect(finding?.type).toBe('accumulation');
    expect(finding?.severity).toBe('high'); // +12% in 5 days
  });
});

describe('detectActivity', () => {
  it('skips stocks with too little history', () => {
    expect(detectActivity(withToday(calmBars(5), { volume: 90_000, turnover: 9_000_000 }))).toEqual([]);
  });
});

describe('assessManipulationRisk', () => {
  it('rates a small illiquid jump with no news as high', () => {
    const result = assessManipulationRisk({ marketCap: 1e9, averageTurnover20d: 500_000, priceMove5dPct: 35, hasNewsOrDisclosure: false });
    expect(result.level).toBe('high');
    expect(result.reasons.length).toBeGreaterThan(2);
  });

  it('rates a large liquid stock with an announcement as low', () => {
    const result = assessManipulationRisk({ marketCap: 3e11, averageTurnover20d: 5e7, priceMove5dPct: 4, hasNewsOrDisclosure: true });
    expect(result.level).toBe('low');
  });
});

describe('classifyDisclosure', () => {
  it('recognises CSE categories', () => {
    expect(classifyDisclosure('PARAGON CEYLON PLC: DEALINGS BY DIRECTORS (23 Nov 2026)')?.type).toBe('director_dealing');
    expect(classifyDisclosure('ABC PLC: MANDATORY OFFER - offer document')?.type).toBe('takeover');
    expect(classifyDisclosure('XYZ PLC: Clarification on the unusual price movement')?.type).toBe('cse_price_query');
    expect(classifyDisclosure('XYZ PLC: Interim financial statements')).toBeNull();
  });
});

describe('findAnnouncedStock', () => {
  const stocks = [
    { id: 1, symbol: 'PARA.N0000', name: 'PARAGON CEYLON PLC' },
    { id: 2, symbol: 'JKH.N0000', name: 'JOHN KEELLS HOLDINGS PLC' },
  ];

  it('matches by company name', () => {
    expect(findAnnouncedStock('PARAGON CEYLON PLC: DEALINGS BY DIRECTORS (23 Nov 2026)', stocks)?.id).toBe(1);
  });

  it('matches by symbol prefix', () => {
    expect(findAnnouncedStock('JKH.N0000: Dealings by directors', stocks)?.id).toBe(2);
  });

  it('returns null when unknown', () => {
    expect(findAnnouncedStock('UNKNOWN PLC: DEALINGS BY DIRECTORS', stocks)).toBeNull();
  });
});

describe('announcementFromRow', () => {
  it('builds a title and unique URL when CSE gives only company + category', () => {
    const announcement = announcementFromRow({
      announcementId: 40152,
      createdDate: 1795435460000,
      dateOfAnnouncement: '23 Nov 2026',
      announcementCategory: 'DEALINGS BY DIRECTORS',
      company: 'PARAGON CEYLON PLC',
      symbol: null,
      remarks: null,
    });
    expect(announcement?.title).toBe('PARAGON CEYLON PLC: DEALINGS BY DIRECTORS (23 Nov 2026)');
    expect(announcement?.url).toContain('40152');
    expect(announcement?.publishedAt).not.toBeNull();
  });

  it('skips rows with nothing to show', () => {
    expect(announcementFromRow({ company: 'ABC PLC' })).toBeNull();
  });
});
