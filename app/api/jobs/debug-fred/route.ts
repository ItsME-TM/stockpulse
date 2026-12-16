// TEMPORARY: checks DBnomics (IMF primary commodity prices mirror) from Vercel. Removed before review.
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function probe(url: string) {
  const started = Date.now();
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(15000) });
    const text = await r.text();
    return { url, status: r.status, ms: Date.now() - started, length: text.length, head: text.slice(0, 300), tail: text.slice(-400) };
  } catch (e: any) {
    return { url, ms: Date.now() - started, error: String(e?.message), cause: String(e?.cause?.code ?? e?.cause?.message ?? '') };
  }
}

export async function GET() {
  return NextResponse.json([
    await probe('https://api.db.nomics.world/v22/series/IMF/PCPS/M.W00.PCOALAU.USD?observations=1&format=json'),
    await probe('https://api.db.nomics.world/v22/search?q=coal%20australia&limit=5'),
  ]);
}
