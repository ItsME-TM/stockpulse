// Forgot password (/login/forgot): emails a link that opens Set a new password (/login/reset).
import ForgotPasswordForm from '@/components/ForgotPasswordForm';

export const metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto max-w-sm pt-8 sm:pt-16">
      <h1 className="page-title">Forgot your password?</h1>
      <p className="mb-5 mt-1 text-sm muted">Enter your email and we&apos;ll send you a link to set a new one.</p>
      <ForgotPasswordForm />
    </div>
  );
}
