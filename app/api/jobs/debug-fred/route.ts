// TEMPORARY: reproduces the coal fetch the way the job does it. Removed before review.
import { NextRequest, NextResponse } from 'next/server';
import { fetchFredMonthly } from '@/lib/sources/fred';
import { politeFetch } from '@/lib/scraping/fetcher';

export const maxDuration = 60;
const URL_ = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=PCOALAUUSDM';

async function attempt(label: string, run: () => Promise<unknown>) {
  const started = Date.now();
  try {
    const result = await run();
    return { label, ok: true, ms: Date.now() - started, result };
  } catch (e: any) {
    return { label, ok: false, ms: Date.now() - started, error: String(e?.message), cause: String(e?.cause?.code ?? e?.cause?.message ?? '') };
  }
}

export async function GET(request: NextRequest) {
  void request.nextUrl.searchParams; // dynamic, like the job routes
  const out = [];
  for (let i = 0; i < 3; i++) out.push(await attempt(`fetchFredMonthly #${i + 1}`, async () => (await fetchFredMonthly('PCOALAUUSDM', '2025-01-01')).length));
  for (let i = 0; i < 2; i++)
    out.push(await attempt(`politeFetch no-store + text #${i + 1}`, async () => (await (await politeFetch(URL_, { headers: { Accept: 'text/csv' }, cache: 'no-store', retries: 0 })).text()).length));
  for (let i = 0; i < 2; i++)
    out.push(await attempt(`politeFetch default + text #${i + 1}`, async () => (await (await politeFetch(URL_, { headers: { Accept: 'text/csv' }, retries: 0 })).text()).length));
  return NextResponse.json({ region: process.env.VERCEL_REGION ?? null, out });
}
