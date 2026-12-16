// Tests: broken RSS feeds are repaired, coal comes monthly from FRED, and a partly failed job shows in the health check.
import { describe, expect, it } from 'vitest';
import Parser from 'rss-parser';
import { repairFeedXml } from '@/lib/sources/rss';
import { parseFredCsv } from '@/lib/sources/fred';
import { COMMODITIES, isMonthly } from '@/lib/commodities/catalogue';
import { commodityTrend, trendSentence, trendWindowLabel } from '@/lib/commodities/trend';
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

describe('parseFredCsv', () => {
  it('reads monthly values and skips the header and missing months', () => {
    const csv = 'observation_date,PCOALAUUSDM\n2026-09-01,104.5\n2026-10-01,.\n2026-11-01,110.25\n\n';
    expect(parseFredCsv(csv)).toEqual([
      { date: '2026-09-01', close: 104.5 },
      { date: '2026-11-01', close: 110.25 },
    ]);
  });
});

describe('monthly coal price', () => {
  const coal = COMMODITIES.find((commodity) => commodity.code === 'coal')!;

  it('comes from FRED, not the dead Yahoo symbol', () => {
    expect(coal.yahooSymbol).toBeNull();
    expect(coal.fredSeries).toBe('PCOALAUUSDM');
    expect(isMonthly(coal)).toBe(true);
    expect(COMMODITIES.filter((commodity) => commodity.code !== 'coal').every((commodity) => !isMonthly(commodity))).toBe(true);
  });

  it('compares this month with last month', () => {
    const trend = commodityTrend(coal, [
      { date: '2026-09-01', close: 100 },
      { date: '2026-10-01', close: 100 },
      { date: '2026-11-01', close: 112 },
    ]);
    expect(trend.change1dPct).toBeNull();
    expect(trend.change20dPct).toBeCloseTo(12);
    expect(trend.direction).toBe(1);
    expect(trendWindowLabel(coal)).toBe('1 month');
    expect(trendSentence(trend)).toBe('Coal up 12.0% in a month to 112.00 USD per tonne');
  });

  it('still uses 20 trading days for daily prices', () => {
    const brent = COMMODITIES.find((commodity) => commodity.code === 'brent')!;
    expect(trendWindowLabel(brent)).toBe('20 days');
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
