// TEMPORARY: reproduces the coal fetch inside a job-like sequence from Vercel. Removed before review.
import { NextResponse } from 'next/server';
import https from 'node:https';
import { politeFetch } from '@/lib/scraping/fetcher';
import { COMMODITIES } from '@/lib/commodities/catalogue';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const URL_ = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=PCOALAUUSDM';

function http1Get(url: string): Promise<{ status: number; length: number }> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'StockPulseLK/0.1 (personal research)', Accept: 'text/csv' }, timeout: 15000 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, length: body.length }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

async function attempt(label: string, run: () => Promise<unknown>) {
  const started = Date.now();
  try {
    return { label, ok: true, ms: Date.now() - started, result: await run() };
  } catch (e: any) {
    return { label, ok: false, ms: Date.now() - started, error: String(e?.message), cause: String(e?.cause?.code ?? e?.cause?.message ?? '') };
  }
}

export async function GET() {
  const out = [];
  out.push(await attempt('fred politeFetch first', async () => (await politeFetch(URL_, { headers: { Accept: 'text/csv' }, retries: 0 })).status));
  for (const c of COMMODITIES.filter((c) => c.yahooSymbol).slice(0, 4)) {
    out.push(await attempt(`yahoo ${c.code}`, async () => (await politeFetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(c.yahooSymbol!)}?range=3mo&interval=1d`, { retries: 0 })).status));
  }
  out.push(await attempt('fred politeFetch after yahoo', async () => (await politeFetch(URL_, { headers: { Accept: 'text/csv' }, retries: 0 })).status));
  out.push(await attempt('fred plain fetch', async () => (await fetch(URL_, { headers: { Accept: 'text/csv' } })).status));
  out.push(await attempt('fred https.get (HTTP/1.1)', () => http1Get(URL_)));
  return NextResponse.json({ region: process.env.VERCEL_REGION ?? null, node: process.version, out });
}
