'use client';

import { useEffect } from 'react';
import Link from 'next/link';

// Shown when a page fails to load (a database or CSE hiccup), instead of Next's raw error screen.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="card mx-auto max-w-lg space-y-3 text-center" role="alert">
      <h1 className="page-title !text-xl">Something went wrong loading this page</h1>
      <p className="text-sm muted">
        Usually a short hiccup with the database or a data source. Your data is safe. Try again, or go back to the dashboard.
      </p>
      {error.digest && <p className="text-xs muted">Reference: {error.digest}</p>}
      <div className="flex justify-center gap-2">
        <button type="button" className="btn-primary" onClick={reset}>
          Try again
        </button>
        <Link href="/" className="btn">
          Dashboard
        </Link>
      </div>
    </div>
  );
}
