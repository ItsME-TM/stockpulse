'use client';

// If a reset email's link lands on the sign-in page (for example when Supabase's Redirect URLs don't list /login/reset
// yet and it falls back to the Site URL), pass the link's details on to Set a new password instead of losing them.
import { useEffect } from 'react';
import { isResetLinkHash, RESET_PATH } from '@/lib/auth/passwordReset';

export default function ResetLinkForwarder() {
  useEffect(() => {
    if (isResetLinkHash(window.location.hash)) window.location.replace(RESET_PATH + window.location.hash);
  }, []);
  return null;
}
