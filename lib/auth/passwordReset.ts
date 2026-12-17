// Helpers for "Forgot password" and "Set a new password" (/login/forgot, /login/reset). Pure: no imports, tested in
// tests/password-reset.test.ts.

/** The shortest new password StockPulse accepts. */
export const MIN_PASSWORD_LENGTH = 8;

/** Where the reset email sends you: the Set a new password page on the site you asked from. */
export const RESET_PATH = '/login/reset';

/** Cookie set while a reset link's sign-in is fresh: lets you set a new password without typing the old one. */
export const RECOVERY_COOKIE = 'sp-password-recovery';
export const RECOVERY_COOKIE_SECONDS = 60 * 60;

export type ResetLink =
  | { kind: 'none' }
  /** A working reset link: the one-time sign-in it carries. */
  | { kind: 'recovery'; accessToken: string; refreshToken: string }
  /** A link Supabase refused (expired, already used, or broken). */
  | { kind: 'error'; message: string };

// The reset email's link lands with its details after "#" (or, for some errors, after "?").
function linkParams(hash: string, search: string): URLSearchParams {
  const params = new URLSearchParams(search.replace(/^\?/, ''));
  new URLSearchParams(hash.replace(/^#/, '')).forEach((value, key) => params.set(key, value));
  return params;
}

/** What a reset email link brought you here with. Pass window.location.hash and window.location.search. */
export function readResetLink(hash: string, search: string): ResetLink {
  const params = linkParams(hash, search);
  const errorCode = params.get('error_code') || params.get('error');
  if (errorCode) {
    if (errorCode === 'otp_expired' || errorCode === 'access_denied') {
      return { kind: 'error', message: 'That reset link has expired or was already used. Ask for a new one.' };
    }
    return { kind: 'error', message: "That reset link didn't work. Ask for a new one." };
  }
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken && (params.get('type') ?? 'recovery') === 'recovery') {
    return { kind: 'recovery', accessToken, refreshToken };
  }
  return { kind: 'none' };
}

/** True when the address carries a reset link's details, so the sign-in page can pass them on to /login/reset. */
export function isResetLinkHash(hash: string): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('type') === 'recovery' || params.has('error_code');
}

/** The full address of the Set a new password page, from the host the request came to. */
export function resetRedirectUrl(host: string | null): string | null {
  if (!host) return null;
  const protocol = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
  return `${protocol}://${host}${RESET_PATH}`;
}

/** Checks a new password and its repeat. Returns what to fix, or null when it's fine. */
export function checkNewPassword(password: string, repeat: string): string | null {
  if (password.trim().length === 0) return "A password can't be empty or only spaces.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password !== repeat) return "The two passwords don't match.";
  return null;
}

/** Turns Supabase Auth's messages into plain words for the password screens. */
export function friendlyAuthError(message: string, code?: string): string {
  const lower = `${code ?? ''} ${message}`.toLowerCase();
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return "Your current password isn't right.";
  }
  if (lower.includes('email_address_not_authorized') || lower.includes('not authorized')) {
    return "StockPulse can't send email to that address yet. The email sender needs setting up in Supabase.";
  }
  if (lower.includes('over_email_send_rate_limit') || lower.includes('email rate limit')) {
    return 'Too many emails were sent just now. Try again in an hour.';
  }
  const wait = /after (\d+) seconds?/.exec(lower);
  if (wait) return `Please wait ${wait[1]} seconds, then try again.`;
  if (lower.includes('over_request_rate_limit') || lower.includes('rate limit')) {
    return 'Too many tries. Wait a minute, then try again.';
  }
  if (lower.includes('same_password') || lower.includes('different from the old')) {
    return "That's your current password. Pick a new one.";
  }
  if (lower.includes('weak_password') || lower.includes('password should')) {
    return `That password is too easy to guess. Use at least ${MIN_PASSWORD_LENGTH} characters, mixing letters and numbers.`;
  }
  if (lower.includes('reauthentication')) {
    return 'For safety, sign out and sign back in, then change your password.';
  }
  if (lower.includes('session_not_found') || lower.includes('auth session missing') || lower.includes('session_expired') || lower.includes('jwt expired')) {
    return 'This reset link has run out. Ask for a new one.';
  }
  if (lower.includes('fetch failed') || lower.includes('network')) {
    return "Can't reach the sign-in server. Check your connection and try again.";
  }
  if (lower.includes('invalid email') || lower.includes('email_address_invalid')) {
    return "That email address doesn't look right.";
  }
  return message;
}
