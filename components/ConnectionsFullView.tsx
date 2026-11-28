'use client';
// Full-screen view of the connections map for phones. In portrait the map is turned sideways, so it gets the long side
// of the screen and reads like the desktop map without rotating the phone. Turning the phone to landscape also works.
import { ReactNode, useEffect, useRef, useState } from 'react';
import { lockScroll } from '@/lib/ui/scroll-lock';

interface ConnectionsFullViewProps {
  title: string;
  children: ReactNode; // the map, sized to fill the view
}

export function ConnectionsFullView({ title, children }: ConnectionsFullViewProps) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const unlockScroll = lockScroll(document.documentElement.style);
    const opener = openRef.current;
    closeRef.current?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      unlockScroll();
      opener?.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <>
      <button ref={openRef} type="button" className="btn shrink-0" onClick={() => setOpen(true)}>
        ⛶ Full view
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={title} className="conn-full">
          <div className="conn-full-stage">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{title}</h2>
              <button ref={closeRef} type="button" className="btn" onClick={() => setOpen(false)}>
                ✕ Close
              </button>
            </div>
            <div className="min-h-0 flex-1">{children}</div>
            <p className="text-xs muted">Tap a stock to open it.</p>
          </div>
        </div>
      )}
    </>
  );
}
