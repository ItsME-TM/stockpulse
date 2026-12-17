'use server';

// Forgot password and Set a new password (pages /login/forgot and /login/reset).
// Flow: /login/forgot asks Supabase to email a reset link -> the link opens /login/reset with a one-time sign-in after "#"
// -> startRecovery turns it into the normal login cookies -> setNewPassword saves the new password and signs out
// every other device. Signed in already? /login/reset changes the password too, after checking the current one.
import { cookies, headers } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { getSessionClient } from '@/lib/db/session';
import {
  checkNewPassword,
  friendlyAuthError,
  RECOVERY_COOKIE,
  RECOVERY_COOKIE_SECONDS,
  resetRedirectUrl,
} from '@/lib/auth/passwordReset';

export interface ForgotState {
  sent?: boolean;
  error?: string;
}

export interface RecoveryResult {
  ok: boolean;
  error?: string;
}

export interface NewPasswordState {
  done?: boolean;
  error?: string;
}

// A short-lived client that keeps nothing in cookies. "implicit" makes the email link carry its one-time sign-in in the
// address itself, so it works even when opened in another browser than the one that asked (for example Mail opening
// Safari while you asked from the Home Screen app). The cookie-based default would only work in the same browser.
function oneOffClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Problems worth showing on Forgot password. Anything else still says "sent", so the page never tells a stranger
// whether an email address has an account.
function isSendProblem(message: string, code?: string): boolean {
  const lower = `${code ?? ''} ${message}`.toLowerCase();
  return /rate limit|after \d+ seconds?|not authorized|invalid email|email_address_invalid|fetch failed|network/.test(lower);
}

export async function requestPasswordReset(_previous: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = String(formData.get('email') ?? '').trim();
  if (!email) return { error: 'Enter your email address.' };

  const redirectTo = resetRedirectUrl((await headers()).get('host'));
  if (!redirectTo) return { error: "Couldn't work out this site's address. Try again from the StockPulse site." };

  try {
    const { error } = await oneOffClient().auth.resetPasswordForEmail(email, { redirectTo });
    if (error && isSendProblem(error.message, error.code)) return { error: friendlyAuthError(error.message, error.code) };
  } catch (error) {
    return { error: friendlyAuthError(error instanceof Error ? error.message : 'network') };
  }
  return { sent: true };
}

// Called by /login/reset as it opens from the email link: swaps the link's one-time sign-in for the login cookies.
export async function startRecovery(accessToken: string, refreshToken: string): Promise<RecoveryResult> {
  if (!accessToken || !refreshToken) return { ok: false, error: "That reset link didn't work. Ask for a new one." };
  const client = await getSessionClient();
  const { data, error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (error || !data.user) {
    return { ok: false, error: error ? friendlyAuthError(error.message, error.code) : 'This reset link has run out. Ask for a new one.' };
  }
  // Remembers, for one hour and for this account only, that you came from a reset link: no current password needed.
  (await cookies()).set(RECOVERY_COOKIE, data.user.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: RECOVERY_COOKIE_SECONDS,
  });
  return { ok: true };
}

export async function setNewPassword(_previous: NewPasswordState, formData: FormData): Promise<NewPasswordState> {
  const password = String(formData.get('password') ?? '');
  const repeat = String(formData.get('repeat') ?? '');
  const current = String(formData.get('current_password') ?? '');

  const client = await getSessionClient();
  const { data } = await client.auth.getUser();
  const user = data.user;
  if (!user) return { error: 'This reset link has run out. Ask for a new one.' };

  const problem = checkNewPassword(password, repeat);
  if (problem) return { error: problem };

  const cookieStore = await cookies();
  const fromResetLink = cookieStore.get(RECOVERY_COOKIE)?.value === user.id;

  // Signed in the normal way: check the current password first, so an unlocked phone alone can't change it.
  if (!fromResetLink) {
    if (!current) return { error: 'Enter your current password.' };
    if (!user.email) return { error: 'This account has no email address, so the password cannot be checked here.' };
    const checker = oneOffClient();
    const { error } = await checker.auth.signInWithPassword({ email: user.email, password: current });
    if (error) return { error: friendlyAuthError(error.message, error.code) };
    // scope 'local': ends only the check's own sign-in (the default would sign out every device, this one included).
    await checker.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }

  const { error } = await client.auth.updateUser({ password });
  if (error) return { error: friendlyAuthError(error.message, error.code) };

  // A new password should lock out anyone else: end every other sign-in (other phones, other browsers). This one stays.
  await client.auth.signOut({ scope: 'others' }).catch(() => undefined);
  cookieStore.delete(RECOVERY_COOKIE);
  return { done: true };
}
