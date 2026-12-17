// Set a new password (/login/reset). The reset email's link opens here; signed in already, it changes your password
// (Admin > Password links here). Under /login so the middleware lets you in before you are signed in.
import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/db/session';
import { RECOVERY_COOKIE } from '@/lib/auth/passwordReset';
import ResetPasswordForm from '@/components/ResetPasswordForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Set a new password' };

export default async function ResetPasswordPage() {
  const { user } = await getCurrentUser();
  const fromResetLink = Boolean(user) && (await cookies()).get(RECOVERY_COOKIE)?.value === user?.id;
  return (
    <div className="mx-auto max-w-sm pt-8 sm:pt-16">
      <ResetPasswordForm signedInEmail={user?.email ?? null} fromResetLink={fromResetLink} />
    </div>
  );
}
