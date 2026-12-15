'use client';
// Full-screen view of the connections map for phones. It covers the whole screen with a close (✕) button. With the
// phone held upright the view is turned sideways, so the wide map gets the long side of the screen: turn the phone to
// read it, and the whole map fits. With the phone already sideways it shows as is. Drag to move the map; pinch or use
// + and − to zoom, and Fit to see all of it again.
// The view is drawn straight into <body> (a portal): the stock page's sections are animated in with a transform, and
// a position: fixed box inside a transformed one is held inside that section instead of covering the screen.
// Dragging and pinching are handled here rather than by the browser's own scrolling, because the browser doesn't
// reliably turn finger movements round with a turned view.
import { MouseEvent, PointerEvent, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '@/lib/ui/scroll-lock';
import { Point, ZoomLimits, clampOffset, clampWidth, offsetAfterZoom, screenDeltaToView, screenPointToView, zoomLimits } from '@/lib/ui/map-zoom';

interface ConnectionsFullViewProps {
  title: string;
  mapWidth: number; // the drawing's own size (its viewBox), for its shape
  mapHeight: number;
  children: ReactNode; // the map, sized to fill the box it is put in
}

const BUTTON_STEP = 1.4;
const FIT_MARGIN = 8; // space left round the map at Fit, on each side
const TAP_SLOP = 6; // a finger that moves less than this is a tap, so a stock link still opens
const TURNED_QUERY = '(orientation: portrait)'; // must match the media query that turns .conn-full-stage

interface View {
  width: number;
  x: number;
  y: number;
}

function FullViewPanel({ title, mapWidth, mapHeight, children, onClose }: ConnectionsFullViewProps & { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [limits, setLimits] = useState<ZoomLimits | null>(null);
  const viewRef = useRef<View | null>(null);
  const limitsRef = useRef<ZoomLimits | null>(null);
  const turned = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const travelled = useRef(0);
  viewRef.current = view;
  limitsRef.current = limits;

  const mapHeightAt = useCallback((width: number) => (width * mapHeight) / mapWidth, [mapWidth, mapHeight]);

  // Moves and sizes the map, kept inside the view.
  const show = useCallback(
    (next: View) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const offset = clampOffset(
        { x: next.x, y: next.y },
        { width: next.width, height: mapHeightAt(next.width) },
        { width: viewport.clientWidth, height: viewport.clientHeight },
      );
      const shown = { width: next.width, ...offset };
      viewRef.current = shown; // so the next finger movement builds on this one before React redraws
      setView(shown);
    },
    [mapHeightAt],
  );

  const zoomTo = useCallback(
    (nextWidth: number, focus?: Point) => {
      const viewport = viewportRef.current;
      const current = viewRef.current;
      const currentLimits = limitsRef.current;
      if (!viewport || !current || !currentLimits) return;
      const width = clampWidth(nextWidth, currentLimits);
      const point = focus ?? { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
      show({ width, ...offsetAfterZoom(current, point, current.width, width) });
    },
    [show],
  );

  // Measure the space the map has (inside the turned view, so not turned itself), now and whenever the phone turns.
  // The map opens at Fit, and stays at Fit across a turn if it was there.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const query = window.matchMedia(TURNED_QUERY);
    const measure = () => {
      turned.current = query.matches;
      const next = zoomLimits(viewport.clientWidth - 2 * FIT_MARGIN, viewport.clientHeight - 2 * FIT_MARGIN, mapWidth, mapHeight);
      const previous = limitsRef.current;
      const current = viewRef.current;
      limitsRef.current = next;
      setLimits(next);
      const wasAtFit = !current || !previous || current.width <= previous.fit + 0.5;
      show(wasAtFit ? { width: next.fit, x: 0, y: 0 } : { ...current, width: clampWidth(current.width, next) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    query.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      query.removeEventListener('change', measure);
    };
  }, [mapWidth, mapHeight, show]);

  // Lock the page behind, put the keyboard on Close, close on Escape, and keep Safari from zooming the whole page
  // when you pinch (the map zooms itself instead).
  useEffect(() => {
    const unlockScroll = lockScroll(document.documentElement.style);
    closeRef.current?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    const panel = panelRef.current;
    const stopPageZoom = (event: Event) => event.preventDefault();
    window.addEventListener('keydown', onKey);
    panel?.addEventListener('gesturestart', stopPageZoom, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey);
      panel?.removeEventListener('gesturestart', stopPageZoom);
      unlockScroll();
    };
  }, [onClose]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (pointers.current.size === 0) travelled.current = 0;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(event.pointerId);
    const viewport = viewportRef.current;
    const current = viewRef.current;
    if (!before || !viewport || !current) return;
    const others = [...pointers.current.entries()].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    const after = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, after);

    if (others.length === 0) {
      // One finger: drag.
      const delta = screenDeltaToView(after.x - before.x, after.y - before.y, turned.current);
      travelled.current += Math.hypot(delta.x, delta.y);
      show({ ...current, x: current.x + delta.x, y: current.y + delta.y });
      return;
    }

    // Two fingers: zoom round the point between them, and move with them.
    travelled.current = Infinity;
    const other = others[0];
    const oldDistance = Math.hypot(before.x - other.x, before.y - other.y);
    const newDistance = Math.hypot(after.x - other.x, after.y - other.y);
    const box = viewport.getBoundingClientRect();
    const oldMiddle = screenPointToView((before.x + other.x) / 2, (before.y + other.y) / 2, box, turned.current);
    const newMiddle = screenPointToView((after.x + other.x) / 2, (after.y + other.y) / 2, box, turned.current);
    const currentLimits = limitsRef.current;
    const width = currentLimits ? clampWidth((current.width * newDistance) / Math.max(oldDistance, 1), currentLimits) : current.width;
    const zoomed = offsetAfterZoom(current, oldMiddle, current.width, width);
    show({ width, x: zoomed.x + newMiddle.x - oldMiddle.x, y: zoomed.y + newMiddle.y - oldMiddle.y });
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  // After a drag or a pinch, the lifted finger isn't a tap on a stock.
  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (travelled.current > TAP_SLOP) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const atFit = !!limits && !!view && view.width <= limits.fit + 0.5;
  const atMax = !!limits && !!view && view.width >= limits.max - 0.5;

  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-label={title} className="conn-full">
      <div className="conn-full-stage">
        <div className="conn-full-bar">
          <h2 className="min-w-0 truncate font-semibold">{title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className="btn conn-full-zoom" aria-label="Zoom out" disabled={atFit} onClick={() => view && zoomTo(view.width / BUTTON_STEP)}>
              −
            </button>
            <button type="button" className="btn conn-full-zoom" aria-label="Zoom in" disabled={atMax} onClick={() => view && zoomTo(view.width * BUTTON_STEP)}>
              +
            </button>
            <button type="button" className="btn" disabled={atFit} onClick={() => limits && show({ width: limits.fit, x: 0, y: 0 })}>
              Fit
            </button>
            <button ref={closeRef} type="button" className="btn conn-full-close" aria-label="Close full view" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>
        <div
          ref={viewportRef}
          className="conn-full-view"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={onClickCapture}
        >
          {view && (
            <div className="conn-full-map" style={{ width: view.width, height: mapHeightAt(view.width), transform: `translate3d(${view.x}px, ${view.y}px, 0)` }}>
              {children}
            </div>
          )}
        </div>
        <p className="conn-full-hint text-xs muted">Drag to move, pinch to zoom, tap a stock to open it.</p>
      </div>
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
