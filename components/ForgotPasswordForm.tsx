'use client';

// The Forgot password form: asks Supabase to email a reset link, then says to check the inbox.
import Link from 'next/link';
import { useActionState } from 'react';
import SubmitButton from '@/components/SubmitButton';
import { requestPasswordReset, type ForgotState } from '@/app/login/password-actions';

export default function ForgotPasswordForm() {
  const [state, formAction] = useActionState<ForgotState, FormData>(requestPasswordReset, {});

  if (state.sent) {
    return (
      <div className="card space-y-3">
        <p className="text-sm">
          If that email has a StockPulse account, a reset link is on its way. Check your inbox (and spam). The link works once and
          runs out after an hour.
        </p>
        <Link href="/login" className="btn w-full">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <>
      <form action={formAction} className="card space-y-3">
        <input className="input" name="email" type="email" placeholder="Email" required autoComplete="email" />
        {state.error && (
          <p className="shake text-sm text-down" role="alert">
            {state.error}
          </p>
        )}
        <SubmitButton variant="primary" className="w-full" pendingLabel="Sending...">
          Send reset link
        </SubmitButton>
      </form>
      <p className="mt-3 text-sm">
        <Link href="/login" className="muted hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
