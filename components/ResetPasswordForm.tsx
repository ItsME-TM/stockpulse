'use client';

// Set a new password. Opened from the reset email, it first turns the link's one-time sign-in into the login cookies
// (startRecovery), then asks for the new password twice. Opened while signed in, it also asks for the current password.
import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import SubmitButton from '@/components/SubmitButton';
import { setNewPassword, startRecovery, type NewPasswordState } from '@/app/login/password-actions';
import { MIN_PASSWORD_LENGTH, readResetLink } from '@/lib/auth/passwordReset';

type Stage = { kind: 'checking' } | { kind: 'link-error'; message: string } | { kind: 'no-session' } | { kind: 'ready'; fromResetLink: boolean };

interface Props {
  signedInEmail: string | null;
  fromResetLink: boolean;
}

export default function ResetPasswordForm({ signedInEmail, fromResetLink }: Props) {
  const [stage, setStage] = useState<Stage>({ kind: 'checking' });
  const [state, formAction] = useActionState<NewPasswordState, FormData>(setNewPassword, {});
  const linkRead = useRef(false);

  useEffect(() => {
    if (linkRead.current) return; // read the link once (React may run this twice in development)
    linkRead.current = true;
    const link = readResetLink(window.location.hash, window.location.search);
    if (link.kind !== 'none') {
      // Take the one-time sign-in out of the address bar and history straight away.
      window.history.replaceState(window.history.state, '', window.location.pathname);
    }
    if (link.kind === 'error') {
      setStage({ kind: 'link-error', message: link.message });
      return;
    }
    if (link.kind === 'recovery') {
      startRecovery(link.accessToken, link.refreshToken)
        .then((result) => setStage(result.ok ? { kind: 'ready', fromResetLink: true } : { kind: 'link-error', message: result.error ?? 'That reset link didn\'t work. Ask for a new one.' }))
        .catch(() => setStage({ kind: 'link-error', message: "Can't reach the server. Check your connection and open the link again." }));
      return;
    }
    setStage(signedInEmail ? { kind: 'ready', fromResetLink } : { kind: 'no-session' });
  }, [signedInEmail, fromResetLink]);

  if (state.done) {
    return (
      <>
        <h1 className="page-title">Password changed</h1>
        <div className="card mt-5 space-y-3">
          <p className="text-sm">Your new password is saved. Any other phone or browser signed in to StockPulse has been signed out.</p>
          <Link href="/" className="btn-primary w-full">
            Open StockPulse
          </Link>
        </div>
      </>
    );
  }

  if (stage.kind === 'checking') {
    return (
      <>
        <h1 className="page-title">Set a new password</h1>
        <p className="mt-3 text-sm muted" aria-live="polite">
          Checking your link...
        </p>
      </>
    );
  }

  if (stage.kind === 'link-error' || stage.kind === 'no-session') {
    return (
      <>
        <h1 className="page-title">Set a new password</h1>
        <div className="card mt-5 space-y-3">
          <p className="text-sm" role="alert">
            {stage.kind === 'link-error' ? stage.message : 'Open this page from the link in your reset email, or ask for a new link.'}
          </p>
          <Link href="/login/forgot" className="btn-primary w-full">
            Send a new reset link
          </Link>
          <Link href="/login" className="btn w-full">
            Back to sign in
          </Link>
        </div>
      </>
    );
  }

  const needsCurrent = !stage.fromResetLink;
  return (
    <>
      <h1 className="page-title">{needsCurrent ? 'Change your password' : 'Set a new password'}</h1>
      <p className="mb-5 mt-1 text-sm muted">
        {signedInEmail ? <>For {signedInEmail}. </> : null}
        Use at least {MIN_PASSWORD_LENGTH} characters. Other phones and browsers will be signed out.
      </p>
      <form action={formAction} className="card space-y-3">
        {/* Lets password managers save the new password against the right account. */}
        {signedInEmail && <input type="email" name="username" value={signedInEmail} autoComplete="username" readOnly hidden />}
        {needsCurrent && (
          <input className="input" name="current_password" type="password" placeholder="Current password" required autoComplete="current-password" />
        )}
        <input className="input" name="password" type="password" placeholder="New password" required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" />
        <input className="input" name="repeat" type="password" placeholder="New password again" required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" />
        {state.error && (
          <p className="shake text-sm text-down" role="alert">
            {state.error}
          </p>
        )}
        <SubmitButton variant="primary" className="w-full" pendingLabel="Saving...">
          Save new password
        </SubmitButton>
      </form>
      {needsCurrent && (
        <p className="mt-3 text-sm">
          <Link href="/login/forgot" className="muted hover:underline">
            Forgot your current password?
          </Link>
        </p>
      )}
    </>
  );
}
