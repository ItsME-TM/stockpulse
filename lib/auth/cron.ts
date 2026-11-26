// Protects the job routes: only requests carrying the secret CRON_SECRET header may run a job.
import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

const CRON_HEADER = 'x-cron-secret';

function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

// Returns a 401 response when the secret is wrong, or null when the call is allowed.
// Vercel cron sends "Authorization: Bearer <CRON_SECRET>", so both forms work.
export function rejectIfNotCron(request: NextRequest): NextResponse | null {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 });
  }
  const headerSecret = request.headers.get(CRON_HEADER) ?? '';
  const bearer = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (safeEqual(headerSecret, expected) || safeEqual(bearer, expected)) return null;
  return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
}
