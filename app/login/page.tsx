import { signIn } from './actions';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-4 text-xl font-bold">Sign in</h1>
      <form action={signIn} className="card space-y-3">
        <input className="input" name="email" type="email" placeholder="Email" required autoComplete="email" />
        <input className="input" name="password" type="password" placeholder="Password" required autoComplete="current-password" />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" type="submit">
          Sign in
        </button>
      </form>
      <p className="mt-3 text-xs muted">Single-user app: create your user in the Supabase dashboard (Authentication, Users).</p>
    </div>
  );
}
