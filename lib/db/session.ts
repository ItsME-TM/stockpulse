import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cache } from 'react';

// Per-request client that acts as the signed-in user (RLS applies).
export async function getSessionClient() {
  const cookieStore = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: the middleware refreshes the session instead.
        }
      },
    },
  });
}

// cache(): the layout and the page both call this during one page render. Each call is a network
// round trip to Supabase, so sharing one result per request makes every page noticeably faster.
export const getCurrentUser = cache(async () => {
  const client = await getSessionClient();
  const { data } = await client.auth.getUser();
  return { client, user: data.user };
});
