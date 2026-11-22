'use client';

import { useFormStatus } from 'react-dom';

interface SubmitButtonProps {
  children: React.ReactNode;
  pendingLabel?: string;
  variant?: 'secondary' | 'primary';
  className?: string;
  ariaLabel?: string;
}

// Must be rendered inside a <form>: useFormStatus tells us when that form's action is running.
export default function SubmitButton({ children, pendingLabel, variant = 'secondary', className = '', ariaLabel }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  const variantClass = variant === 'primary' ? 'btn-primary' : 'btn';

  return (
    <button type="submit" disabled={pending} aria-busy={pending} aria-label={ariaLabel} className={`${variantClass} ${className}`}>
      {pending && <span className="spinner" aria-hidden="true" />}
      <span>{pending && pendingLabel ? pendingLabel : children}</span>
    </button>
  );
}
