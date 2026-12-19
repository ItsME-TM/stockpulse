'use client';

// Submit button with a spinner for filter forms that update the page in place (next/form).
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ButtonLabel } from '@/components/SubmitButton';

const GIVE_UP_AFTER_MS = 15_000; // same filters submitted again: the URL does not change, so stop spinning anyway

// Submit button for filter forms (next/form). next/form navigates with router.push, so React's useFormStatus never
// reports "pending"; this button spins from the click until the new results (a new query string) arrive.
export default function FilterSubmitButton({ children, pendingLabel = 'Filtering...' }: { children: React.ReactNode; pendingLabel?: string }) {
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const hasSwapped = useRef(false);
  if (pending) hasSwapped.current = true;

  useEffect(() => {
    setPending(false);
  }, [searchParams]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(false), GIVE_UP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  function onClick(event: React.MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    if (form && !form.checkValidity()) return; // the browser shows the problem instead of submitting
    setPending(true);
  }

  return (
    <button type="submit" onClick={onClick} aria-busy={pending} className="btn-primary">
      {pending && <span className="spinner" aria-hidden="true" />}
      <ButtonLabel pending={pending} animate={hasSwapped.current}>
        {pending ? pendingLabel : children}
      </ButtonLabel>
    </button>
  );
}
