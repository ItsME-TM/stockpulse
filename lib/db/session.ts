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

/** The signed-in user, as far as the pages need to know. */
export interface SessionUser {
  id: string;
  email: string | null;
}

/** Reads the user from a verified login token, or null when nobody is signed in. */
export function userFromClaims(claims: { sub?: unknown; email?: unknown } | null | undefined): SessionUser | null {
  if (typeof claims?.sub !== 'string' || !claims.sub) return null;
  return { id: claims.sub, email: typeof claims.email === 'string' && claims.email ? claims.email : null };
}

// cache(): the layout and the page both call this during one page render, so they share one result.
// The middleware has already asked Supabase whether this login is still good. Here getClaims() checks the token's
// signature on this server instead of asking again, so a page makes one login request, not two. (A project that still
// signs tokens with the old shared secret can't be checked here: getClaims() then asks Supabase, as before.)
export const getCurrentUser = cache(async () => {
  const client = await getSessionClient();
  const { data } = await client.auth.getClaims();
  return { client, user: userFromClaims(data?.claims) };
});
