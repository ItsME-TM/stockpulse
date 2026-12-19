'use client';

// One-time success / problem message after a form action, removed from the URL afterwards.
import { useEffect, useState } from 'react';
import { FLASH_PARAMS, FlashTone, guessTone } from '@/lib/ui/flash';

const SUCCESS_HIDE_AFTER_MS = 6000; // problems stay until dismissed, so they are not missed
const LEAVE_MS = 260; // the close animation: the message fades and the page below slides up into its place

type Phase = 'open' | 'leaving' | 'gone';

const TONE_STYLE: Record<FlashTone, string> = {
  success: 'tone-up border-transparent',
  problem: 'tone-down border-transparent toast-problem',
};

// One-time feedback after a form action: blue for success (fades after a few seconds), orange for a problem.
// It springs in, a success draws a tick (with a thin bar that runs down until it closes), a problem gives one short
// shake. Closing slides the page up smoothly instead of jumping.
// The message is removed from the address bar, so reloading the page does not show it again.
export default function FlashMessage({ message, tone }: { message: string | null | undefined; tone?: FlashTone }) {
  const [phase, setPhase] = useState<Phase>(message ? 'open' : 'gone');
  const resolvedTone = tone ?? guessTone(message ?? '');

  useEffect(() => {
    setPhase(message ? 'open' : 'gone');
    if (!message) return;
    const url = new URL(window.location.href);
    FLASH_PARAMS.forEach((key) => url.searchParams.delete(key));
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    if (resolvedTone !== 'success') return;
    const timer = setTimeout(() => setPhase('leaving'), SUCCESS_HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [message, resolvedTone]);

  useEffect(() => {
    if (phase !== 'leaving') return;
    const timer = setTimeout(() => setPhase('gone'), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (!message || phase === 'gone') return null;
  return (
    <div className={`toast-wrap ${phase === 'leaving' ? 'toast-leaving' : ''}`}>
      <div className="toast-inner">
        <div className={`toast ${TONE_STYLE[resolvedTone]}`} role={resolvedTone === 'problem' ? 'alert' : 'status'}>
          {resolvedTone === 'success' ? <SuccessIcon /> : <ProblemIcon />}
          <span className="min-w-0 flex-1 break-words">{message}</span>
          <button type="button" onClick={() => setPhase('leaving')} className="toast-close" aria-label="Dismiss message">
            ×
          </button>
          {resolvedTone === 'success' && <span className="toast-timer" style={{ animationDuration: `${SUCCESS_HIDE_AFTER_MS}ms` }} aria-hidden="true" />}
        </div>
      </div>
    </div>
  );
}

// A ring that draws itself, then the tick.
function SuccessIcon() {
  return (
    <svg viewBox="0 0 20 20" className="toast-icon" aria-hidden="true">
      <circle cx="10" cy="10" r="8.25" pathLength={1} className="toast-draw toast-draw-ring" />
      <path d="M6.3 10.3l2.5 2.5 5-5.4" pathLength={1} className="toast-draw toast-draw-tick" />
    </svg>
  );
}

function ProblemIcon() {
  return (
    <svg viewBox="0 0 20 20" className="toast-icon" aria-hidden="true">
      <circle cx="10" cy="10" r="8.25" pathLength={1} className="toast-draw toast-draw-ring" />
      <path d="M10 5.8v5" className="toast-mark" />
      <path d="M10 14.1v.1" className="toast-mark" />
    </svg>
  );
}
