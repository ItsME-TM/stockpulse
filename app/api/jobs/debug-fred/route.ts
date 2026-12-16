// TEMPORARY: compares how FRED answers different request headers from Vercel. Removed before review.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
const URL_ = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=PCOALAUUSDM';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 StockPulseLK/0.1 (personal research)';

async function probe(label: string, headers: Record<string, string>) {
  const started = Date.now();
  try {
    const r = await fetch(URL_, { headers, cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const text = await r.text();
    return { label, status: r.status, ms: Date.now() - started, length: text.length, tail: text.slice(-80) };
  } catch (e: any) {
    return { label, ms: Date.now() - started, error: String(e?.message), cause: String(e?.cause?.code ?? e?.cause?.message ?? e?.name) };
  }
}

export async function GET() {
  return NextResponse.json({
    region: process.env.VERCEL_REGION ?? null,
    results: [
      await probe('app chrome UA + text/csv', { 'User-Agent': CHROME, Accept: 'text/csv' }),
      await probe('app chrome UA + */*', { 'User-Agent': CHROME, Accept: '*/*' }),
      await probe('plain bot UA', { 'User-Agent': 'Mozilla/5.0 (compatible; StockPulseBot/1.0)', Accept: 'application/json,text/plain,*/*' }),
      await probe('no UA', {}),
    ],
  });
}
