// Hashing and URL clean-up (drops tracking parameters) so the same article is not saved twice.
import { createHash } from 'node:crypto';

const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref'];

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function normalizeUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    TRACKING_PARAMS.forEach((param) => url.searchParams.delete(param));
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    return url.toString().replace(/\/$/, '');
  } catch {
    return rawUrl.trim();
  }
}

export function urlHash(rawUrl: string): string {
  return sha256(normalizeUrl(rawUrl));
}

// Catches the same story syndicated under different URLs: hash of the cleaned title.
export function contentHash(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/\s+-\s+[^-]+$/, '') // drop " - Outlet Name" suffix used by Google News
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return sha256(cleaned);
}
