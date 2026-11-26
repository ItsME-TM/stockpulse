'use client';

// Form submit button with a spinner and optional "are you sure?" question.
import { useFormStatus } from 'react-dom';

interface SubmitButtonProps {
  children: React.ReactNode;
  pendingLabel?: string;
  variant?: 'secondary' | 'primary';
  className?: string;
  ariaLabel?: string;
  confirmMessage?: string; // for actions that delete something: asks "are you sure?" first
}

// Must be rendered inside a <form>: useFormStatus tells us when that form's action is running.
export default function SubmitButton({ children, pendingLabel, variant = 'secondary', className = '', ariaLabel, confirmMessage }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  const variantClass = variant === 'primary' ? 'btn-primary' : 'btn';

  function onClick(event: React.MouseEvent<HTMLButtonElement>) {
    if (confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
  }

  return (
    <button type="submit" onClick={onClick} disabled={pending} aria-busy={pending} aria-label={ariaLabel} className={`${variantClass} ${className}`}>
      {pending && <span className="spinner" aria-hidden="true" />}
      <span>{pending && pendingLabel ? pendingLabel : children}</span>
    </button>
  );
}
