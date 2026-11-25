'use client';

import { useEffect, useState } from 'react';
import { FLASH_PARAMS, FlashTone, guessTone } from '@/lib/ui/flash';

const SUCCESS_HIDE_AFTER_MS = 6000; // problems stay until dismissed, so they are not missed

const TONE_STYLE: Record<FlashTone, string> = {
  success: 'border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100',
  problem: 'border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-100',
};

// One-time feedback after a form action: blue for success (fades after a few seconds), orange for a problem.
// The message is removed from the address bar, so reloading the page does not show it again.
export default function FlashMessage({ message, tone }: { message: string | null | undefined; tone?: FlashTone }) {
  const [visible, setVisible] = useState(Boolean(message));
  const resolvedTone = tone ?? guessTone(message ?? '');

  useEffect(() => {
    setVisible(Boolean(message));
    if (!message) return;
    const url = new URL(window.location.href);
    FLASH_PARAMS.forEach((key) => url.searchParams.delete(key));
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    if (resolvedTone !== 'success') return;
    const timer = setTimeout(() => setVisible(false), SUCCESS_HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [message, resolvedTone]);

  if (!message || !visible) return null;
  return (
    <div className={`fade-in flex items-start justify-between gap-3 rounded-xl border p-3 text-sm ${TONE_STYLE[resolvedTone]}`} role={resolvedTone === 'problem' ? 'alert' : 'status'}>
      <span className="break-words">{message}</span>
      <button type="button" onClick={() => setVisible(false)} className="shrink-0 rounded px-1 opacity-70 hover:opacity-100" aria-label="Dismiss message">
        ×
      </button>
    </div>
  );
}
