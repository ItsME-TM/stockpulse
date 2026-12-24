// Protects /api/wallpaper, the read-only feed for the Horizon desktop wallpaper. It has its own secret, so the copy
// saved on a PC can never run jobs (CRON_SECRET) or reach the database (service key).
import { createHash, timingSafeEqual } from 'node:crypto';

export const MIN_TOKEN_LENGTH = 32;

function sha256(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

export type TokenCheck = 'ok' | 'wrong' | 'not-configured';

// Only the Authorization header counts: a secret in the address would end up in logs and browser history.
// Hashing first gives both sides the same length, so the comparison takes the same time whatever was sent.
export function checkWallpaperToken(authorization: string | null, expected: string | undefined): TokenCheck {
  if (!expected || expected.length < MIN_TOKEN_LENGTH) return 'not-configured';
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return 'wrong';
  return timingSafeEqual(sha256(token), sha256(expected)) ? 'ok' : 'wrong';
}
