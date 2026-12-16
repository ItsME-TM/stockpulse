// TEMPORARY: checks public price sources from Vercel's network. Removed before review.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; StockPulseBot/1.0)', Accept: 'application/json,text/plain,*/*' };

async function probe(url: string) {
  try {
    const r = await fetch(url, { headers: UA, cache: 'no-store' });
    const text = await r.text();
    return { url, status: r.status, length: text.length, head: text.slice(0, 600) };
  } catch (e) {
    return { url, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function GET() {
  const urls = [
    'https://query1.finance.yahoo.com/v8/finance/chart/MTF%3DF?range=3mo&interval=1d',
    'https://query1.finance.yahoo.com/v8/finance/chart/MTF%3DF?range=2y&interval=1d',
    'https://query1.finance.yahoo.com/v1/finance/search?q=coal%20futures&quotesCount=15&newsCount=0',
    'https://query1.finance.yahoo.com/v1/finance/search?q=newcastle%20coal&quotesCount=15&newsCount=0',
    'https://fred.stlouisfed.org/graph/fredgraph.csv?id=PCOALAUUSDM',
  ];
  const results = [];
  for (const u of urls) results.push(await probe(u));
  return NextResponse.json(results);
}
