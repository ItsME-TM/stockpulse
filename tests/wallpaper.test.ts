// Tests: the desktop wallpaper's feed, its secret, and that only that one address skips the login.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { checkWallpaperToken } from '@/lib/auth/wallpaper';
import { COMMODITIES } from '@/lib/commodities/catalogue';
import { commodityTrend } from '@/lib/commodities/trend';
import { buildWallpaperFeed, FeedInput } from '@/lib/wallpaper/feed';
import { config } from '@/middleware';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/lib/wallpaper/load', () => ({ loadWallpaperFeed: load }));
import { GET } from '@/app/api/wallpaper/route';

const TOKEN = 'a'.repeat(64);

// 21 closes, so the 20-day change is exactly `pct`.
function trend(code: string, pct: number) {
  const commodity = COMMODITIES.find((entry) => entry.code === code)!;
  return commodityTrend(commodity, Array.from({ length: 21 }, (_, day) => ({ date: `2026-11-${String(day + 1).padStart(2, '0')}`, close: 100 + (pct * day) / 20 })));
}

const INPUT: FeedInput = {
  asOf: '2026-12-24T06:12:00.000Z',
  live: true,
  index: { value: 21480.6, changePct: 0.87 },
  indexHistory: Array.from({ length: 40 }, (_, day) => 21000 + day),
  quotes: [
    { symbol: 'JKH.N0000', sector: 'Capital Goods', changePct: 4 },
    { symbol: 'COMB.N0000', sector: 'Banks', changePct: 1 },
    { symbol: 'LFIN.N0000', sector: 'Diversified Financials', changePct: 3 },
    { symbol: 'UML.N0000', sector: 'Automobiles & Components', changePct: -5 },
    { symbol: 'ACL.N0000', sector: 'Capital Goods', changePct: 0 },
  ],
  mine: [
    { symbol: 'COMB.N0000', signal: 'HOLD', weight: 1010 },
    { symbol: 'JKH.N0000', signal: 'BUY', weight: 3120 },
    { symbol: 'NOTRADE.N0000', signal: null, weight: 500 },
  ],
  trends: [trend('brent', -8.2), trend('usd_lkr', 2.3), trend('gold', 1), trend('cotton', 20)],
  mood: 'bullish',
  foreignNet: 12,
};

describe('wallpaper feed', () => {
  const feed = buildWallpaperFeed(INPUT);

  it('splits movers and breadth', () => {
    expect(feed.rising.map((mover) => mover.symbol)).toEqual(['JKH', 'LFIN', 'COMB']);
    expect(feed.falling).toEqual([{ symbol: 'UML', changePct: -5 }]);
    expect(feed.breadth).toEqual({ rising: 3, falling: 1, unchanged: 1 });
    expect(feed.index?.history).toHaveLength(30);
  });

  it('weighs your stocks by value and never sends the values', () => {
    // (3120 + 1010) today against (3000 + 1000) before.
    expect(feed.mineChangePct).toBe(3.25);
    expect(feed.mine[0]).toEqual({ symbol: 'JKH', signal: 'BUY', changePct: 4 });
    expect(feed.mine[2].changePct).toBeNull();
    expect(Object.keys(feed.mine[0])).toEqual(['symbol', 'signal', 'changePct']);
  });

  it('draws a line only for a price that moved enough, the right way round', () => {
    expect(feed.links).toContainEqual({ from: 'Oil', to: 'Transport', effect: 1, strength: 3 }); // cheaper oil helps
    expect(feed.links).toContainEqual({ from: 'Dollar', to: 'Vehicles', effect: -1, strength: 3 });
    expect(feed.links.some((link) => link.from === 'Gold')).toBe(false); // +1% is steady
    expect(feed.world.map((price) => price.name)).toEqual(['Oil', 'Gold', 'Dollar']); // cotton is not shown
  });

  it('puts banks and finance companies together', () => {
    expect(feed.sectors.find((sector) => sector.name === 'Finance')?.changePct).toBe(2);
    expect(feed.sectors.find((sector) => sector.name === 'Hotels')?.changePct).toBeNull();
  });

  it('copes with an empty database', () => {
    const empty = buildWallpaperFeed({ ...INPUT, index: null, indexHistory: [], quotes: [], mine: [], trends: [], mood: null, foreignNet: null });
    expect(empty.mineChangePct).toBeNull();
    expect(empty.rising).toEqual([]);
  });
});

describe('wallpaper secret', () => {
  it('accepts only the exact secret in the Authorization header', () => {
    expect(checkWallpaperToken(`Bearer ${TOKEN}`, TOKEN)).toBe('ok');
    expect(checkWallpaperToken(`Bearer ${TOKEN}b`, TOKEN)).toBe('wrong');
    expect(checkWallpaperToken(TOKEN, TOKEN)).toBe('wrong');
    expect(checkWallpaperToken(null, TOKEN)).toBe('wrong');
  });

  it('stays closed when the secret is missing or short', () => {
    expect(checkWallpaperToken('Bearer ', undefined)).toBe('not-configured');
    expect(checkWallpaperToken('Bearer short', 'short')).toBe('not-configured');
  });
});

describe('GET /api/wallpaper', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    load.mockReset();
  });
  const get = (headers: Record<string, string> = {}, query = '') => GET(new NextRequest(`https://app.test/api/wallpaper${query}`, { headers }));

  it('reads nothing without the right secret, and ignores one in the address', async () => {
    vi.stubEnv('WALLPAPER_TOKEN', TOKEN);
    expect((await get()).status).toBe(401);
    expect((await get({}, `?token=${TOKEN}`)).status).toBe(401);
    expect(load).not.toHaveBeenCalled();
  });

  it('answers with the secret and is never cached on the way', async () => {
    vi.stubEnv('WALLPAPER_TOKEN', TOKEN);
    load.mockResolvedValue({ version: 1 });
    const reply = await get({ authorization: `Bearer ${TOKEN}` });
    expect(await reply.json()).toEqual({ version: 1 });
    expect(reply.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps error details out of the reply', async () => {
    vi.stubEnv('WALLPAPER_TOKEN', TOKEN);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    load.mockRejectedValue(new Error('stocks: secret detail'));
    const reply = await get({ authorization: `Bearer ${TOKEN}` });
    expect(reply.status).toBe(503);
    expect(await reply.text()).not.toContain('secret detail');
  });
});

describe('login check', () => {
  it('is skipped for the feed only', () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test('/api/wallpaper')).toBe(false);
    expect(matcher.test('/api/wallpaper/other')).toBe(true);
    expect(matcher.test('/portfolio')).toBe(true);
  });
});
