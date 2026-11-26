'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

// "← Back" to wherever you came from (Dashboard, Screener, News ...). Opened directly (e.g. from Telegram), it goes to a
// sensible page instead of leaving the app.
export default function BackLink({ fallbackHref, fallbackLabel }: { fallbackHref: string; fallbackLabel: string }) {
  const router = useRouter();

  function onClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (window.history.length <= 1) return; // nothing to go back to: follow the link
    event.preventDefault();
    router.back();
  }

  return (
    <Link href={fallbackHref} onClick={onClick} className="inline-flex items-center gap-1 text-sm muted hover:text-[var(--accent)]" aria-label={`Back (or ${fallbackLabel})`}>
      ← Back
    </Link>
  );
}
