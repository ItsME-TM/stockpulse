import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

// Keeps the Supabase session fresh and sends signed-out visitors to /login.
// /api/jobs/* is excluded: those routes are protected by CRON_SECRET instead.
// /api/telegram is excluded: Telegram calls it, protected by the webhook secret token and the chat id.
// /api/wallpaper is excluded: the desktop wallpaper calls it, protected by its own WALLPAPER_TOKEN.

// Next.js quietly loads every visible link ahead of time ("prefetch"). With all the tabs on screen that is a dozen requests
// at once; if each one renewed the session they would race to use the same one-time refresh token, the losers would clear
// the login cookies, and you would be signed out while just moving between pages. Prefetches therefore skip the session
// work: the real page load right after does it (and still sends signed-out visitors to /login).
// Only Next's own router header counts: for it the server renders just the layout and the loading placeholder
// (app/loading.tsx), never the page's data, so faking the header shows a stranger nothing.
function isRouterPrefetch(request: NextRequest): boolean {
  return request.headers.get('next-router-prefetch') !== null;
}

// Supabase keeps the login in cookies named sb-<project>-auth-token (split into .0, .1 ... when large).
function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token'));
}

export async function middleware(request: NextRequest) {
  const isLoginPage = request.nextUrl.pathname.startsWith('/login');
  if (isRouterPrefetch(request) && hasSessionCookie(request)) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data, error } = await supabase.auth.getUser();
  if (data.user || isLoginPage) return response;

  // A network hiccup reaching Supabase is not a sign-out: let the page load (it checks the user again) instead of
  // throwing you out to the login page. Only a missing or rejected session goes to /login.
  const couldNotReachSupabase = error !== null && error.name === 'AuthRetryableFetchError';
  if (couldNotReachSupabase && hasSessionCookie(request)) return NextResponse.next({ request });

  return NextResponse.redirect(new URL('/login', request.url));
}

export const config = {
  // The manifest, icons and iPhone launch images (/splash/...) must load without a login, or the phone can't read them when installing.
  // The service worker (/sw.js, phone notifications) too: a redirect to /login would stop it from installing.
  matcher: ['/((?!api/jobs|api/telegram|api/wallpaper$|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icon|apple-icon|splash/).*)'],
};
