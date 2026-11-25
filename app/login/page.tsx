import SubmitButton from '@/components/SubmitButton';
import { signIn } from './actions';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-4 text-xl font-bold">Sign in</h1>
      <form action={signIn} className="card space-y-3">
        <input className="input" name="email" type="email" placeholder="Email" required autoComplete="email" />
        <input className="input" name="password" type="password" placeholder="Password" required autoComplete="current-password" />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <SubmitButton variant="primary" className="w-full" pendingLabel="Signing in...">
          Sign in
        </SubmitButton>
      </form>
      <p className="mt-3 text-xs muted">Single-user app: create your user in the Supabase dashboard (Authentication, Users).</p>
    </div>
  );
}
