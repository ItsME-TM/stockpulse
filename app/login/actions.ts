'use server';

// Sign in / sign out form actions (Supabase email + password).
import { redirect } from 'next/navigation';
import { getSessionClient } from '@/lib/db/session';

export async function signIn(formData: FormData) {
  const email = String(formData.get('email') ?? '');
  const password = String(formData.get('password') ?? '');
  const client = await getSessionClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) redirect('/login?error=' + encodeURIComponent(error.message));
  redirect('/');
}

export async function signOut() {
  const client = await getSessionClient();
  await client.auth.signOut();
  redirect('/login');
}
