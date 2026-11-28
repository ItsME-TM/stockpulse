'use client';

// Desktop top bar tabs (every page, grouped), with the sliding highlight.
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_GROUPS, activeLink } from '@/lib/ui/nav';

interface IndicatorPosition {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Must sit inside a <Link>: shows a pulsing dot while that link's page is loading.
export function PendingDot() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span className="nav-pending-dot" aria-hidden="true" />;
}

// Desktop header: every page visible at once, in its group (Markets | Your money | System), with a highlight that
// slides to the open page. Phones and tablets use MobileNav (bottom tab bar) instead, so this is hidden below lg.
export default function NavLinks({ className = '' }: { className?: string }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const [indicator, setIndicator] = useState<IndicatorPosition | null>(null);
  const activeHref = activeLink(pathname)?.href ?? null;

  useLayoutEffect(() => {
    function placeIndicator() {
      const nav = navRef.current;
      const element = activeHref ? linkRefs.current.get(activeHref) : undefined;
      if (!nav || !element) {
        setIndicator(null);
        return;
      }
      const navBox = nav.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      setIndicator({ left: box.left - navBox.left, top: box.top - navBox.top, width: box.width, height: box.height });
    }
    placeIndicator();
    // The tab row can wrap onto a second line on narrow screens, and the font may arrive after the first paint.
    const observer = new ResizeObserver(placeIndicator);
    if (navRef.current) observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [activeHref]);

  return (
    <nav ref={navRef} aria-label="Main" className={`relative items-center ${className}`}>
      {NAV_GROUPS.map((group, groupIndex) => (
        <Fragment key={group.title}>
          {groupIndex > 0 && <span className="nav-divider" aria-hidden="true" />}
          {group.links.map((link) => {
            const active = link.href === activeHref;
            return (
              <Link
                key={link.href}
                href={link.href}
                ref={(element) => {
                  if (element) linkRefs.current.set(link.href, element);
                  else linkRefs.current.delete(link.href);
                }}
                aria-current={active ? 'page' : undefined}
                className={`nav-link ${active ? 'nav-link-active' : ''}`}
              >
                {link.label}
                <PendingDot />
              </Link>
            );
          })}
        </Fragment>
      ))}
      <span
        className="nav-indicator"
        aria-hidden="true"
        style={{
          left: 0,
          top: 0,
          width: indicator?.width ?? 0,
          height: indicator?.height ?? 0,
          transform: `translate(${indicator?.left ?? 0}px, ${indicator?.top ?? 0}px)`,
          opacity: indicator ? 1 : 0,
        }}
      />
    </nav>
  );
}
