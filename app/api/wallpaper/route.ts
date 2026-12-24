// GET /api/wallpaper: the read-only feed for the Horizon desktop wallpaper (Authorization: Bearer <WALLPAPER_TOKEN>).
import { NextRequest, NextResponse } from 'next/server';
import { checkWallpaperToken } from '@/lib/auth/wallpaper';
import { loadWallpaperFeed } from '@/lib/wallpaper/load';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const PRIVATE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };

export async function GET(request: NextRequest) {
  const check = checkWallpaperToken(request.headers.get('authorization'), process.env.WALLPAPER_TOKEN);
  if (check === 'not-configured') {
    console.error('wallpaper: WALLPAPER_TOKEN is missing or shorter than 32 characters');
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: PRIVATE });
  }
  if (check === 'wrong') return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: PRIVATE });

  try {
    return NextResponse.json(await loadWallpaperFeed(), { headers: PRIVATE });
  } catch (error) {
    console.error('wallpaper feed failed', error); // details stay in the server log
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: PRIVATE });
  }
}
