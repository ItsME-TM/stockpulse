// Tests: Forgot password / Set a new password helpers (lib/auth/passwordReset.ts).
import { describe, expect, it } from 'vitest';
import {
  checkNewPassword,
  friendlyAuthError,
  isResetLinkHash,
  MIN_PASSWORD_LENGTH,
  readResetLink,
  resetRedirectUrl,
} from '@/lib/auth/passwordReset';

describe('reading the reset email link', () => {
  it('finds the one-time sign-in after "#"', () => {
    const link = readResetLink('#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer&type=recovery', '');
    expect(link).toEqual({ kind: 'recovery', accessToken: 'abc', refreshToken: 'def' });
  });

  it('says plainly when the link expired or was used', () => {
    const link = readResetLink('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', '');
    expect(link.kind).toBe('error');
    if (link.kind === 'error') expect(link.message).toMatch(/expired or was already used/);
  });

  it('reads errors that arrive after "?" too', () => {
    const link = readResetLink('', '?error=server_error&error_description=oops');
    expect(link.kind).toBe('error');
    if (link.kind === 'error') expect(link.message).toMatch(/didn't work/);
  });

  it('ignores a plain visit and half a link', () => {
    expect(readResetLink('', '')).toEqual({ kind: 'none' });
    expect(readResetLink('#access_token=abc&type=recovery', '')).toEqual({ kind: 'none' });
  });

  it('does not treat a sign-up confirmation link as a reset', () => {
    expect(readResetLink('#access_token=abc&refresh_token=def&type=signup', '')).toEqual({ kind: 'none' });
  });

  it('spots reset links that landed on the sign-in page', () => {
    expect(isResetLinkHash('#access_token=a&refresh_token=b&type=recovery')).toBe(true);
    expect(isResetLinkHash('#error=access_denied&error_code=otp_expired')).toBe(true);
    expect(isResetLinkHash('')).toBe(false);
    expect(isResetLinkHash('#section-2')).toBe(false);
  });
});

describe('reset link address', () => {
  it('points at /login/reset on the same site', () => {
    expect(resetRedirectUrl('stockpulse.vercel.app')).toBe('https://stockpulse.vercel.app/login/reset');
    expect(resetRedirectUrl('localhost:3000')).toBe('http://localhost:3000/login/reset');
    expect(resetRedirectUrl(null)).toBeNull();
  });
});

describe('checking the new password', () => {
  it(`needs at least ${MIN_PASSWORD_LENGTH} characters`, () => {
    expect(checkNewPassword('short', 'short')).toMatch(/at least 8/);
    expect(checkNewPassword('        ', '        ')).toMatch(/only spaces/);
  });

  it('needs both boxes to match', () => {
    expect(checkNewPassword('longenough1', 'longenough2')).toMatch(/don't match/);
    expect(checkNewPassword('longenough1', 'longenough1')).toBeNull();
  });
});

describe('plain error messages', () => {
  it('rewrites Supabase messages', () => {
    expect(friendlyAuthError('New password should be different from the old password.', 'same_password')).toMatch(/current password/);
    expect(friendlyAuthError('For security purposes, you can only request this after 42 seconds.')).toBe('Please wait 42 seconds, then try again.');
    expect(friendlyAuthError('Email rate limit exceeded', 'over_email_send_rate_limit')).toMatch(/Try again in an hour/);
    expect(friendlyAuthError('Invalid login credentials', 'invalid_credentials')).toMatch(/current password isn't right/);
    expect(friendlyAuthError('Email address not authorized', 'email_address_not_authorized')).toMatch(/email sender/);
    expect(friendlyAuthError('Auth session missing!')).toMatch(/run out/);
    expect(friendlyAuthError('Password should be at least 6 characters.', 'weak_password')).toMatch(/too easy to guess/);
  });

  it('keeps messages it does not know', () => {
    expect(friendlyAuthError('Something new')).toBe('Something new');
  });
});
