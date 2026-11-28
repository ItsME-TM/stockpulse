'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ALL_NAV_LINKS, NAV_GROUPS, activeLink } from '@/lib/ui/nav';
import { lockScroll } from '@/lib/ui/scroll-lock';
import { PendingDot } from './NavLinks';

// Simple outline icons for the four bottom-bar pages (24x24, drawn with the current text colour).
const TAB_ICONS: Record<string, string> = {
  '/': 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5Z',
  '/market': 'M4 19V5m0 14h16M8 15l3-4 3 2 5-6',
  '/ideas': 'M9 18h6m-5 3h4m-2-18a6 6 0 0 0-3.6 10.8c.4.3.6.8.6 1.2v1h6v-1c0-.4.2-.9.6-1.2A6 6 0 0 0 12 3Z',
  '/portfolio': 'M4 7h16v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Zm4 0V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M4 12h16',
};
const MORE_ICON = 'M4 6h16M4 12h16M4 18h16';

function TabIcon({ path }: { path: string }) {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

// Phones and tablets: a bottom tab bar within thumb reach, and a "More" sheet with every page.
// `footer` is rendered at the bottom of the sheet (the layout passes the Sign out form).
export default function MobileNav({ footer }: { footer?: React.ReactNode }) {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname; // read when the sheet closes: same page -> back to where you were
  const current = activeLink(pathname);
  const tabLinks = ALL_NAV_LINKS.filter((link) => link.inTabBar);
  const moreActive = current !== null && !current.inTabBar;

  // showModal() traps focus and closes on Escape; lockScroll keeps the page behind still, at the place you scrolled to.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !sheetOpen) return;
    const openedOn = pathnameRef.current;
    const unlockScroll = lockScroll(document.body.style, window, document.documentElement.style);
    if (!dialog.open) dialog.showModal();
    // showModal focuses the first button; focus the panel instead, without letting the browser scroll anything.
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      unlockScroll(pathnameRef.current === openedOn);
    };
  }, [sheetOpen]);

  // A new page closes the sheet.
  useEffect(() => setSheetOpen(false), [pathname]);

  // Tapping the dimmed area outside the panel closes it (the click lands on the <dialog> itself).
  function onDialogClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) setSheetOpen(false);
  }

  return (
    <>
      <nav aria-label="Main" className="tab-bar lg:hidden">
        {tabLinks.map((link) => {
          const active = current?.href === link.href;
          return (
            <Link key={link.href} href={link.href} aria-current={active ? 'page' : undefined} className={`tab-bar-item ${active ? 'tab-bar-item-active' : ''}`}>
              <TabIcon path={TAB_ICONS[link.href] ?? MORE_ICON} />
              <span className="flex items-center gap-1">
                {link.label === 'Dashboard' ? 'Home' : link.label}
                <PendingDot />
              </span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          className={`tab-bar-item ${moreActive || sheetOpen ? 'tab-bar-item-active' : ''}`}
        >
          <TabIcon path={MORE_ICON} />
          <span>{moreActive && current ? current.label : 'More'}</span>
        </button>
      </nav>

      <dialog ref={dialogRef} className="sheet lg:hidden" aria-label="All pages" onClose={() => setSheetOpen(false)} onClick={onDialogClick}>
        <div ref={panelRef} className="sheet-panel outline-none" tabIndex={-1}>
          <div className="sheet-handle" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">All pages</h2>
            <button type="button" className="btn" onClick={() => setSheetOpen(false)}>
              Close
            </button>
          </div>
          {NAV_GROUPS.map((group) => (
            <section key={group.title} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide muted">{group.title}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {group.links.map((link) => {
                  const active = current?.href === link.href;
                  return (
                    <Link key={link.href} href={link.href} aria-current={active ? 'page' : undefined} className={`sheet-link ${active ? 'sheet-link-active' : ''}`}>
                      {link.label}
                      <PendingDot />
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
          {footer && <div className="border-t pt-3" style={{ borderColor: 'var(--line)' }}>{footer}</div>}
        </div>
      </dialog>
    </>
  );
}
