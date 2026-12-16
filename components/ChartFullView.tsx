'use client';
// Full-screen view for any chart, built like the connections map's full view: it covers the whole screen with a close
// (✕) button, and on a phone held upright it is turned sideways so a wide chart gets the long side of the screen (turn
// the phone to read it). Under the title bar is a row of filters chosen by each chart (time range, lines to show and
// so on), and the chart is drawn again at the size of the screen, so its labels stay sharp instead of being stretched.
// The view is drawn straight into <body> (a portal): the pages' sections are animated in with a transform, and a
// position: fixed box inside a transformed one is held inside that section instead of covering the screen.
import { createContext, ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '@/lib/ui/scroll-lock';
import { RangeKey } from '@/lib/ui/chart-range';

const TURNED_QUERY = '(orientation: portrait)'; // must match the media query that turns .conn-full-stage

interface FullViewState {
  turned: boolean; // the view is turned a quarter turn clockwise (phone held upright)
}

const FullViewContext = createContext<FullViewState | null>(null);

// Inside a full view: whether it is turned. Outside one: null. Charts use it to read a finger's position along the
// chart the right way round, and to stop a sideways drag from scrolling anything.
export function useFullView(): FullViewState | null {
  return useContext(FullViewContext);
}

// Fills the height the full view has left under the filters and any legend, and draws its child at that height.
export function ChartFill({ children, min = 160 }: { children: (height: number) => ReactNode; min?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setHeight(Math.floor(element.clientHeight));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="chart-full-fill">
      {height > 0 && children(Math.max(min, height))}
    </div>
  );
}

// A filter button that is on or off (a line shown or hidden, one choice of several).
export function FilterChip({ on, onClick, children, color, label }: { on: boolean; onClick: () => void; children: ReactNode; color?: string; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={`btn !min-h-0 shrink-0 !gap-1.5 !rounded-lg !px-2.5 !py-1 text-xs ${on ? '' : 'opacity-50'}`}
      style={on ? { borderColor: color ?? 'var(--accent)' } : undefined}
    >
      {color && <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden="true" />}
      {children}
    </button>
  );
}

// A labelled set of chips (e.g. "Range: 1M 3M 6M 1Y All").
export function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1" role="group" aria-label={label}>
      <span className="mr-0.5 text-xs muted">{label}</span>
      {children}
    </div>
  );
}

// One choice from a short list: the chosen one is on.
export function ChoiceChips<T extends string>({ label, options, value, onChange }: { label: string; options: { key: T; label: string }[]; value: T; onChange: (key: T) => void }) {
  if (options.length < 2) return null;
  return (
    <FilterGroup label={label}>
      {options.map((option) => (
        <FilterChip key={option.key} on={value === option.key} onClick={() => onChange(option.key)}>
          {option.label}
        </FilterChip>
      ))}
    </FilterGroup>
  );
}

// The time range chips, for the ranges a chart's history covers.
export function RangeChips({ options, value, onChange }: { options: RangeKey[]; value: RangeKey; onChange: (range: RangeKey) => void }) {
  return <ChoiceChips label="Range" options={options.map((key) => ({ key, label: key }))} value={value} onChange={onChange} />;
}

// Lines (or bars) to show: each one a chip with its colour. At least one stays on.
export function SeriesChips({ series, shown, onToggle }: { series: { key: string; label: string; color: string }[]; shown: (key: string) => boolean; onToggle: (key: string) => void }) {
  if (series.length < 2) return null;
  const onCount = series.filter((item) => shown(item.key)).length;
  return (
    <FilterGroup label="Show">
      {series.map((item) => (
        <FilterChip
          key={item.key}
          on={shown(item.key)}
          color={item.color}
          onClick={() => {
            if (shown(item.key) && onCount <= 1) return; // keep one line on, so the chart never goes blank
            onToggle(item.key);
          }}
        >
          {item.label}
        </FilterChip>
      ))}
    </FilterGroup>
  );
}

interface ChartFullViewProps {
  title: string;
  controls?: ReactNode; // the chart's filters, shown under the title bar
  hint?: string; // one line under the chart
  children: ReactNode; // the chart (use ChartFill to fill the height)
  buttonClassName?: string;
}

function FullViewPanel({ title, controls, hint, children, onClose }: ChartFullViewProps & { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [turned, setTurned] = useState(false);

  useLayoutEffect(() => {
    const query = window.matchMedia(TURNED_QUERY);
    const update = () => setTurned(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // Lock the page behind, put the keyboard on Close, close on Escape, and keep Safari from zooming the whole page when
  // two fingers touch the chart.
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

  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-label={title} className="conn-full">
      <div className="conn-full-stage">
        <div className="conn-full-bar">
          <h2 className="min-w-0 truncate font-semibold">{title}</h2>
          <button ref={closeRef} type="button" className="btn conn-full-close shrink-0" aria-label="Close full view" onClick={onClose}>
            ✕
          </button>
        </div>
        {controls && <div className="chart-full-controls">{controls}</div>}
        <FullViewContext.Provider value={{ turned }}>
          <div className="chart-full-body">{children}</div>
        </FullViewContext.Provider>
        {hint && <p className="conn-full-hint text-xs muted">{hint}</p>}
      </div>
    </div>
  );
}

// The "Full view" button, and the full view itself while it is open. The chart's filter state lives in the chart that
// renders this, so it can share its data, and the filters stay as you left them when you open the view again.
export function ChartFullView(props: ChartFullViewProps) {
  const [open, setOpen] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    openRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <button ref={openRef} type="button" className={`btn chart-full-open ${props.buttonClassName ?? ''}`} onClick={() => setOpen(true)} aria-label={`Full view: ${props.title}`}>
        ⛶ Full view
      </button>
      {open && createPortal(<FullViewPanel {...props} onClose={close} />, document.body)}
    </>
  );
}

// A row that puts the Full view button on the right above a chart (for charts with no header of their own).
export function ChartToolbar({ children }: { children: ReactNode }) {
  return <div className="flex justify-end">{children}</div>;
}
