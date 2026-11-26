// Tests: other assets (interest, maturities) and net worth.
import { describe, expect, it } from 'vitest';
import { allocationSentence, maturitySentence, OtherAsset, summariseWealth, valueNow } from '@/lib/wealth/wealth';
import { formatWealth } from '@/lib/telegram/format';
import { buildDigestBlocks } from '@/lib/notify/digest';

const TODAY = '2026-11-25';

function asset(overrides: Partial<OtherAsset>): OtherAsset {
  return { id: 1, kind: 'fd', name: 'NSB FD', amount: 1_000_000, ratePct: 10, startDate: '2026-05-29', maturityDate: '2026-11-30', notes: null, ...overrides };
}

describe('whole wealth', () => {
  it('adds simple interest to fixed deposits up to today, and stops at maturity', () => {
    expect(valueNow(asset({}), TODAY)).toBeCloseTo(1_000_000 * (1 + 0.1 * (180 / 365)), 6);
    expect(valueNow(asset({ maturityDate: '2026-08-27' }), TODAY)).toBeCloseTo(1_000_000 * (1 + 0.1 * (90 / 365)), 6);
    expect(valueNow(asset({ kind: 'savings', ratePct: 5 }), TODAY)).toBe(1_000_000); // value entered as is
  });

  it('splits net worth and works out the move to the target', () => {
    const summary = summariseWealth(3_000_000, [asset({ id: 1, kind: 'cash', amount: 1_000_000, ratePct: null }), asset({ id: 2, kind: 'savings', amount: 1_000_000, ratePct: null })], TODAY, 50);
    expect(summary.netWorth).toBe(5_000_000);
    expect(summary.equityPct).toBe(60);
    expect(summary.groups[0]).toMatchObject({ label: 'Shares (CSE)', sharePct: 60 });
    expect(summary.moveToTargetRs).toBe(-500_000);
    expect(allocationSentence(summary)).toBe('60% in shares (target 50%): about Rs 500,000 could move from shares to safer holdings.');
    expect(allocationSentence({ ...summary, targetEquityPct: 60, moveToTargetRs: 0 })).toBe('60% in shares (target 60%): on target.');
  });

  it('reminds about maturities', () => {
    const summary = summariseWealth(0, [asset({})], TODAY, null);
    expect(summary.maturingSoon).toHaveLength(1);
    expect(maturitySentence(summary.maturingSoon[0])).toMatch(/^NSB FD \(Fixed deposit\) matures in 5 days \(2026-11-30\): about Rs 1,049,315 before tax/);
    const blocks = buildDigestBlocks({ mode: 'morning', date: TODAY, brief: null, holdings: [], watchlist: [], macroEvents: [], activity: [], maturities: ['NSB FD matures'] });
    expect(blocks).toContain('🏦 Maturing this week\n• NSB FD matures');
  });

  it('answers /wealth', () => {
    const text = formatWealth(summariseWealth(1_000_000, [], TODAY, null));
    expect(text).toContain('Net worth: Rs 1,000,000');
    expect(text).toContain('Add your FDs, T-bills and savings');
  });
});
