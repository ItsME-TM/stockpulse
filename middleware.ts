import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

// Keeps the Supabase session fresh and sends signed-out visitors to /login.
// /api/jobs/* is excluded: those routes are protected by CRON_SECRET instead.
// /api/telegram is excluded: Telegram calls it, protected by the webhook secret token and the chat id.
export async function middleware(request: NextRequest) {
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

  const { data } = await supabase.auth.getUser();
  const isLoginPage = request.nextUrl.pathname.startsWith('/login');
  if (!data.user && !isLoginPage) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return response;
}

export const config = {
  // The manifest and icons must load without a login, or the phone can't read them when installing.
  matcher: ['/((?!api/jobs|api/telegram|_next/static|_next/image|favicon.ico|manifest.webmanifest|icon|apple-icon).*)'],
};
