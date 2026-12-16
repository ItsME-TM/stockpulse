// Tests: broken RSS feeds are repaired, coal is gone everywhere, and a partly failed job shows in the health check.
import { describe, expect, it } from 'vitest';
import Parser from 'rss-parser';
import { repairFeedXml } from '@/lib/sources/rss';
import { COMMODITIES, RETIRED_COMMODITY_CODES } from '@/lib/commodities/catalogue';
import { getFactor } from '@/lib/macro/factors';
import { WORLD_CODES } from '@/lib/market/master-charts';
import { checkHealth, PRICES_READY_MINUTES } from '@/lib/health/health';

const feed = (title: string, description = 'Plain') => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Business</title>
<item><title>${title}</title><link>https://example.lk/a</link><description><![CDATA[${description}]]></description></item>
</channel></rss>`;

describe('repairFeedXml', () => {
  it('turns a bare & in a headline into &amp; so the feed parses (Daily Mirror, Dec 2026)', async () => {
    const broken = feed('SEC & CSE showcase equity returns in Kurunegala');
    const parser = new Parser();
    await expect(parser.parseString(broken)).rejects.toThrow();
    const parsed = await parser.parseString(repairFeedXml(broken));
    expect(parsed.items[0].title).toBe('SEC & CSE showcase equity returns in Kurunegala');
  });

  it('leaves CDATA, real XML entities and numeric entities alone', () => {
    const xml = feed('Tea &amp; rubber &#8211; up', 'M&A <b>news</b> & more');
    expect(repairFeedXml(xml)).toBe(xml);
  });

  it('maps HTML-only names like &nbsp; and keeps unknown names as text', async () => {
    const parsed = await new Parser().parseString(repairFeedXml(feed('Rates&nbsp;rise &foo; today')));
    expect(parsed.items[0].title).toBe('Rates rise &foo; today');
  });
});

describe('coal is removed', () => {
  it('is not a world price, a chart line or a factor any more, and its saved rows are cleared', () => {
    expect(COMMODITIES.some((commodity) => commodity.code === 'coal')).toBe(false);
    expect((WORLD_CODES as readonly string[]).includes('coal')).toBe(false);
    expect(getFactor('coal_price')).toBeUndefined();
    expect(RETIRED_COMMODITY_CODES).toEqual(['coal']);
  });
});

describe('health check: a job that partly failed', () => {
  it('reports an ok run that saved a warning', () => {
    const report = checkHealth({
      today: '2026-11-27',
      minutesOfDay: PRICES_READY_MINUTES + 60,
      nowMs: Date.parse('2026-11-27T12:00:00Z'),
      holidays: new Set(),
      latestPriceDate: '2026-11-27',
      runs: [
        { job: 'scrape-news', status: 'ok', startedAt: '2026-11-27T09:50:00Z', error: 'news sources failed: daily_mirror_business: Invalid character' },
        { job: 'market-data', status: 'ok', startedAt: '2026-11-27T09:45:00Z', error: null },
      ],
      llmUsed: 10,
      llmBudget: 600,
      newestNewsAt: '2026-11-27T10:00:00Z',
    });
    expect(report.problems).toEqual(['The scrape-news job at 15:20 worked, but part of it failed: news sources failed: daily_mirror_business: Invalid character']);
  });
});
