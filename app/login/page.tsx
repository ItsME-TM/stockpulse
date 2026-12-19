// Sign-in page (/login). Single user: the account is created in the Supabase dashboard. Forgot password? goes to
// /login/forgot, which emails a link to /login/reset.
import SubmitButton from '@/components/SubmitButton';
import Link from 'next/link';
import ResetLinkForwarder from '@/components/ResetLinkForwarder';
import { signIn } from './actions';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-sm pt-8 sm:pt-16">
      <ResetLinkForwarder />
      <h1 className="page-title">Welcome back</h1>
      <p className="mb-5 mt-1 text-sm muted">Sign in to see today&apos;s signals, your portfolio and the market.</p>
      <form action={signIn} className={`card space-y-3 ${error ? 'shake' : ''}`}>
        <input className="input" name="email" type="email" placeholder="Email" required autoComplete="email" />
        <input className="input" name="password" type="password" placeholder="Password" required autoComplete="current-password" />
        {error && (
          <p className="text-sm text-down" role="alert">
            {error}
          </p>
        )}
        <SubmitButton variant="primary" className="w-full" pendingLabel="Signing in...">
          Sign in
        </SubmitButton>
      </form>
      <p className="mt-3 text-sm">
        <Link href="/login/forgot" className="muted hover:underline">
          Forgot password?
        </Link>
      </p>
      <p className="mt-3 text-xs muted">Single-user app: create your user in the Supabase dashboard (Authentication, Users).</p>
    </div>
  );
}
