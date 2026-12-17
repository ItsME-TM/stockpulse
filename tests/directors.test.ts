import { describe, expect, it } from 'vitest';
import { dealingSide, directorDealingFromReply, isDirectorDealingCategory } from '@/lib/sources/cse';
import { dealingAction, dealingSentence, DirectorDealingRow, meaningfulField, isMeaningful, summariseByStock, summarySentence, totalsFromTrades } from '@/lib/directors/dealings';
import { buildDigestBlocks } from '@/lib/notify/digest';
import { formatDirectorDealings } from '@/lib/telegram/format';
import { COMMANDS } from '@/lib/telegram/commands';
import { formatRupeesShort } from '@/lib/db/queries';
import { toPlainText } from '@/lib/telegram/layout';

// Trimmed real replies from CSE getAnnouncementById (2026-11-25).
const OWN_PURCHASE = {
  reqBaseAnnouncement: {
    id: 40175,
    dType: 'DealingsByDirectors',
    dateOfAnnouncement: '25 Nov 2026',
    symbol: 'RFL',
    companyName: 'RAMBODA FALLS PLC',
    accTypeRelInterest: false,
    accTypeOwnAcc: true,
    dircetorsName: 'Mr. Kim Leng Yeoh ',
    relInterestAccountName: null,
    natureOfDir: 'Managing Director / Majority Shareholder',
    directorTransactions: [
      { dirId: 22970, transType: 'Purchase ', transactionDate: '25 Nov 2026', quantity: 22000.0, price: 24 },
      { dirId: 22971, transType: 'Purchase ', transactionDate: '25 Nov 2026', quantity: 20000.0, price: 24 },
      { dirId: 22972, transType: 'Purchase ', transactionDate: '25 Nov 2026', quantity: 19629.0, price: 24 },
    ],
  },
  reqAnnouncementDocs: [{ fileUrl: 'cmt/announcement_portal_prod/LA-1327 to CSE.pdf', baseUrl: 'https://cdn.cse.lk/' }],
};

const RELATED_SALE = {
  reqBaseAnnouncement: {
    id: 40161,
    dateOfAnnouncement: '25 Nov 2026',
    symbol: 'MADU',
    accTypeRelInterest: true,
    accTypeOwnAcc: false,
    dircetorsName: 'Don Hasitha Stassen Jayawardena / Cedric Royle Jansz',
    relInterestAccountName: 'Directors of Stassen Exports (Pvt) Ltd',
    natureOfDir: 'Executive Director/ Non Executive Director',
    directorTransactions: [
      { transType: 'Sale', transactionDate: '20 Nov 2026', quantity: 43.0, price: 10 },
      { transType: 'Sale', transactionDate: '23 Nov 2026', quantity: 19657.0, price: 10 },
    ],
  },
  reqAnnouncementDocs: [],
};

function rowFrom(reply: unknown, stockId: number, symbol: string): DirectorDealingRow {
  const dealing = directorDealingFromReply(reply)!;
  return {
    ...totalsFromTrades(dealing.trades),
    announcementId: dealing.announcementId,
    stockId,
    symbol,
    announcedOn: dealing.announcedOn,
    directorNames: dealing.directorNames,
    directorRole: dealing.directorRole,
    ownAccount: dealing.ownAccount,
    relatedParty: dealing.relatedParty,
    url: dealing.url,
  };
}

describe('director dealings from CSE', () => {
  it('recognises the category and trade sides', () => {
    expect(isDirectorDealingCategory('DEALINGS BY DIRECTORS')).toBe(true);
    expect(isDirectorDealingCategory('APPOINTMENT OF DIRECTORS')).toBe(false);
    expect(dealingSide('Purchase ')).toBe('buy');
    expect(dealingSide('Sale')).toBe('sell');
    expect(dealingSide('Transfer')).toBe('other');
  });

  it('parses an own-account purchase', () => {
    const dealing = directorDealingFromReply(OWN_PURCHASE)!;
    expect(dealing.symbolBase).toBe('RFL');
    expect(dealing.announcedOn).toBe('2026-11-25');
    expect(dealing.directorNames).toBe('Mr. Kim Leng Yeoh');
    expect(dealing.ownAccount).toBe(true);
    expect(dealing.trades).toHaveLength(3);
    expect(dealing.url).toBe('https://cdn.cse.lk/cmt/announcement_portal_prod/LA-1327%20to%20CSE.pdf');
    const totals = totalsFromTrades(dealing.trades);
    expect(totals.boughtShares).toBe(61629);
    expect(totals.boughtValue).toBe(61629 * 24);
    expect(totals.soldShares).toBe(0);
  });

  it('parses a related-party sale over several days', () => {
    const dealing = directorDealingFromReply(RELATED_SALE)!;
    expect(dealing.ownAccount).toBe(false);
    expect(dealing.relatedParty).toBe('Directors of Stassen Exports (Pvt) Ltd');
    expect(dealing.url).toBeNull();
    const totals = totalsFromTrades(dealing.trades);
    expect(totals.soldShares).toBe(19700);
    expect(totals.firstTradeDate).toBe('2026-11-20');
    expect(totals.lastTradeDate).toBe('2026-11-23');
  });

  it('returns null for a reply without an announcement', () => {
    expect(directorDealingFromReply({})).toBeNull();
  });
});

describe('director dealing summaries', () => {
  const purchase = rowFrom(OWN_PURCHASE, 1, 'RFL.N0000');
  const sale = rowFrom(RELATED_SALE, 2, 'MADU.N0000');

  it('writes plain sentences', () => {
    expect(dealingSentence(purchase)).toBe(
      'RFL: Mr. Kim Leng Yeoh (Managing Director / Majority Shareholder) bought 61,629 shares for about Rs 1.5 mn (2026-11-25)',
    );
    expect(dealingSentence(sale)).toContain('through Directors of Stassen Exports (Pvt) Ltd sold 19,700 shares');
  });

  it('leaves out filler that points to an attachment', () => {
    const filler = { ...purchase, directorNames: 'Ms. A K Moonesinghe', directorRole: 'Please refer the attachment', boughtShares: 1560000, boughtValue: 14_800_000 };
    expect(dealingSentence(filler)).toBe('RFL: Ms. A K Moonesinghe bought 1,560,000 shares for about Rs 14.8 mn (2026-11-25)');
    expect(meaningfulField('Please refer the attachment')).toBeNull();
    expect(meaningfulField('Refer annexure')).toBeNull();
    expect(meaningfulField('N/A')).toBeNull();
    expect(meaningfulField(' - ')).toBeNull();
    expect(meaningfulField('Managing Director')).toBe('Managing Director');
    expect(meaningfulField('Director (refers to the Chairman)')).toBe('Director (refers to the Chairman)');
  });

  it('writes the action alone for lists that show stock and date beside it', () => {
    expect(dealingAction(purchase)).toBe('Mr. Kim Leng Yeoh (Managing Director / Majority Shareholder) bought 61,629 shares for about Rs 1.5 mn');
    expect(dealingAction(sale)).not.toMatch(/MADU:|\(20\d\d-/);
  });

  it('nets each stock and calls the lean', () => {
    const secondSale = { ...purchase, announcementId: 9, boughtShares: 0, boughtValue: 0, soldShares: 10000, soldValue: 240000 };
    const [rfl, madu] = summariseByStock([purchase, secondSale, sale]);
    expect(rfl.symbol).toBe('RFL.N0000');
    expect(rfl.netValue).toBe(61629 * 24 - 240000);
    expect(rfl.lean).toBe('buying');
    expect(rfl.purchases).toBe(1);
    expect(rfl.sales).toBe(1);
    expect(isMeaningful(rfl)).toBe(true);
    expect(madu.lean).toBe('selling');
    expect(isMeaningful(madu)).toBe(false); // Rs 197,000: too small to matter
    expect(summarySentence(rfl)).toBe('RFL: directors bought Rs 1.2 mn more than they sold (1 purchase, 1 sale).');
  });

  it('formats rupees in short form', () => {
    expect(formatRupeesShort(1_479_096)).toBe('Rs 1.5 mn');
    expect(formatRupeesShort(-2_300_000_000)).toBe('-Rs 2.3 bn');
    expect(formatRupeesShort(85_000)).toBe('Rs 85,000');
  });
});

describe('director dealings in Telegram', () => {
  const purchase = rowFrom(OWN_PURCHASE, 1, 'RFL.N0000');
  const sale = rowFrom(RELATED_SALE, 2, 'MADU.N0000');

  it('adds a digest block only when there is something to say', () => {
    const base = { mode: 'evening' as const, date: '2026-11-25', brief: null, holdings: [], watchlist: [], macroEvents: [], activity: [] };
    const without = buildDigestBlocks({ ...base, directorDealings: { yours: [], market: [] } });
    expect(without.some((block) => block.includes('Director dealings'))).toBe(false);
    const withDealings = buildDigestBlocks({ ...base, directorDealings: { yours: [dealingSentence(sale)], market: [] } });
    const block = withDealings.find((text) => text.includes('Director dealings'))!;
    expect(block).toContain('Your stocks:\n• MADU:');
  });

  it('answers /directors with your stocks first', () => {
    expect(COMMANDS.some((command) => command.name === 'directors')).toBe(true);
    const text = toPlainText(formatDirectorDealings([purchase, sale], new Set([2]), 30));
    expect(text).toContain('Your stocks\n• MADU:');
    expect(text).toContain('Biggest director buying elsewhere\n• RFL: directors bought Rs 1.5 mn');
  });
});
