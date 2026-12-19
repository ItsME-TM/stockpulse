'use client';

// Form submit button with a spinner and optional "are you sure?" question.
import { useRef } from 'react';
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
  // The label only slides once it has changed: on first paint it just sits there (no animation on every button).
  const hasSwapped = useRef(false);
  if (pending && pendingLabel) hasSwapped.current = true;

  function onClick(event: React.MouseEvent<HTMLButtonElement>) {
    if (confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
  }

  return (
    <button type="submit" onClick={onClick} disabled={pending} aria-busy={pending} aria-label={ariaLabel} className={`${variantClass} ${className}`}>
      {pending && <span className="spinner" aria-hidden="true" />}
      <ButtonLabel pending={pending && Boolean(pendingLabel)} animate={hasSwapped.current}>
        {pending && pendingLabel ? pendingLabel : children}
      </ButtonLabel>
    </button>
  );
}

// The button text: "Save" slides up and out as "Saving..." slides in (and back), and the waiting text shimmers.
// The key makes React swap the element, which replays the slide-in.
export function ButtonLabel({ pending, animate, children }: { pending: boolean; animate: boolean; children: React.ReactNode }) {
  return (
    <span key={pending ? 'pending' : 'idle'} className={animate ? 'text-swap' : undefined}>
      <span className={pending ? 'text-shimmer' : undefined}>{children}</span>
    </span>
  );
}
