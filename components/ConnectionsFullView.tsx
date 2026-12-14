'use client';
// Full-screen view of the connections map for phones. It covers the whole screen, the right way up, with a close (✕)
// button. Drag the map in any direction; pinch or use + and − to zoom, and Fit to see all of it.
// The view is drawn straight into <body> (a portal): the stock page's sections are animated in with a transform, and
// a position: fixed box inside a transformed one is held inside that section instead of covering the screen.
import { ReactNode, TouchEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '@/lib/ui/scroll-lock';
import { ZoomLimits, clampWidth, scrollAfterZoom, zoomLimits } from '@/lib/ui/map-zoom';

interface ConnectionsFullViewProps {
  title: string;
  mapWidth: number; // the drawing's own size (its viewBox), for its shape
  mapHeight: number;
  children: ReactNode; // the map, sized to fill the box it is put in
}

const BUTTON_STEP = 1.4;
const MAP_PADDING = 8; // matches .conn-full-map's padding, on each side

interface Pinch {
  distance: number;
  width: number;
}

function touchDistance(event: TouchEvent): number {
  const [a, b] = [event.touches[0], event.touches[1]];
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function FullViewPanel({ title, mapWidth, mapHeight, children, onClose }: ConnectionsFullViewProps & { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [limits, setLimits] = useState<ZoomLimits | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const pendingScroll = useRef<{ left: number; top: number } | 'center' | null>(null);
  const pinch = useRef<Pinch | null>(null);
  const widthRef = useRef<number | null>(null);
  widthRef.current = width;

  // Measure the space the map has, now and whenever the phone is turned.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const measure = () => {
      const next = zoomLimits(scroller.clientWidth - 2 * MAP_PADDING, scroller.clientHeight - 2 * MAP_PADDING, mapWidth, mapHeight);
      setLimits(next);
      setWidth((current) => {
        if (current === null) {
          pendingScroll.current = 'center';
          return next.start;
        }
        return clampWidth(current, next);
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [mapWidth, mapHeight]);

  // After the map changes size, scroll so the same spot stays under the fingers (or open on the company in the middle).
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const target = pendingScroll.current;
    if (!scroller || target === null) return;
    pendingScroll.current = null;
    if (target === 'center') {
      scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) / 2;
    } else {
      scroller.scrollLeft = target.left;
      scroller.scrollTop = target.top;
    }
  }, [width]);

  const zoomTo = useCallback(
    (nextWidth: number, focus?: { x: number; y: number }) => {
      const scroller = scrollRef.current;
      const current = widthRef.current;
      if (!scroller || !limits || current === null) return;
      const clamped = clampWidth(nextWidth, limits);
      if (Math.abs(clamped - current) < 0.5) return;
      const point = focus ?? { x: scroller.clientWidth / 2, y: scroller.clientHeight / 2 };
      pendingScroll.current = scrollAfterZoom({ left: scroller.scrollLeft, top: scroller.scrollTop }, point, current, clamped);
      setWidth(clamped);
    },
    [limits],
  );

  // Lock the page behind, put the keyboard on Close, close on Escape, and keep Safari from zooming the whole page
  // when you pinch the map (the map zooms itself instead).
  useEffect(() => {
    const unlockScroll = lockScroll(document.documentElement.style);
    closeRef.current?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    const scroller = scrollRef.current;
    const stopPageZoom = (event: Event) => event.preventDefault();
    window.addEventListener('keydown', onKey);
    scroller?.addEventListener('gesturestart', stopPageZoom, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey);
      scroller?.removeEventListener('gesturestart', stopPageZoom);
      unlockScroll();
    };
  }, [onClose]);

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length === 2 && widthRef.current !== null) {
      pinch.current = { distance: touchDistance(event), width: widthRef.current };
    }
  }

  function onTouchMove(event: TouchEvent<HTMLDivElement>) {
    const start = pinch.current;
    const scroller = scrollRef.current;
    if (!start || event.touches.length !== 2 || !scroller) return;
    const box = scroller.getBoundingClientRect();
    const focus = {
      x: (event.touches[0].clientX + event.touches[1].clientX) / 2 - box.left,
      y: (event.touches[0].clientY + event.touches[1].clientY) / 2 - box.top,
    };
    zoomTo((start.width * touchDistance(event)) / Math.max(start.distance, 1), focus);
  }

  function onTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length < 2) pinch.current = null;
  }

  const height = width === null ? 0 : (width * mapHeight) / mapWidth;
  const atFit = !!limits && width !== null && width <= limits.fit + 0.5;
  const atMax = !!limits && width !== null && width >= limits.max - 0.5;

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="conn-full">
      <div className="conn-full-bar">
        <h2 className="min-w-0 truncate font-semibold">{title}</h2>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className="btn conn-full-zoom" aria-label="Zoom out" disabled={atFit} onClick={() => zoomTo((width ?? 0) / BUTTON_STEP)}>
            −
          </button>
          <button type="button" className="btn conn-full-zoom" aria-label="Zoom in" disabled={atMax} onClick={() => zoomTo((width ?? 0) * BUTTON_STEP)}>
            +
          </button>
          <button type="button" className="btn" disabled={atFit} onClick={() => limits && zoomTo(limits.fit)}>
            Fit
          </button>
          <button ref={closeRef} type="button" className="btn conn-full-close" aria-label="Close full view" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="conn-full-scroll"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        {width !== null && (
          <div className="conn-full-map" style={{ width, height }}>
            {children}
          </div>
        )}
      </div>
      <p className="conn-full-hint text-xs muted">Drag to move, pinch to zoom, tap a stock to open it.</p>
    </div>
  );
}

export function ConnectionsFullView(props: ConnectionsFullViewProps) {
  const [open, setOpen] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    openRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <button ref={openRef} type="button" className="btn shrink-0" onClick={() => setOpen(true)}>
        ⛶ Full view
      </button>
      {open && createPortal(<FullViewPanel {...props} onClose={close} />, document.body)}
    </>
  );
}
