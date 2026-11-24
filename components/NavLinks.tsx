'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';

interface NavLink {
  href: string;
  label: string;
}

interface IndicatorPosition {
  left: number;
  width: number;
}

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href + '/');
}

// Must sit inside a <Link>: shows a pulsing dot while that link's page is loading.
function PendingDot() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span className="nav-pending-dot" aria-hidden="true" />;
}

export default function NavLinks({ links, className = '' }: { links: NavLink[]; className?: string }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const [indicator, setIndicator] = useState<IndicatorPosition | null>(null);
  const activeHref = links.find((link) => isActive(pathname, link.href))?.href ?? null;

  // Move the underline under the active tab, and scroll that tab into view on narrow screens.
  useLayoutEffect(() => {
    function placeIndicator() {
      const activeLink = activeHref ? linkRefs.current.get(activeHref) : undefined;
      if (!activeLink) {
        setIndicator(null);
        return;
      }
      setIndicator({ left: activeLink.offsetLeft, width: activeLink.offsetWidth });
    }
    placeIndicator();
    window.addEventListener('resize', placeIndicator);
    return () => window.removeEventListener('resize', placeIndicator);
  }, [activeHref]);

  // Only scrolls the tab row sideways (scrollIntoView could also move the whole page up or down).
  useEffect(() => {
    const nav = navRef.current;
    const activeLink = activeHref ? linkRefs.current.get(activeHref) : undefined;
    if (!nav || !activeLink) return;
    const centred = activeLink.offsetLeft - (nav.clientWidth - activeLink.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, centred), behavior: 'smooth' });
  }, [activeHref]);

  // One scrollable row, so the links never wrap into a messy block on a phone.
  return (
    <nav ref={navRef} className={`relative flex gap-x-5 overflow-x-auto whitespace-nowrap text-sm ${className}`}>
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          ref={(element) => {
            if (element) linkRefs.current.set(link.href, element);
            else linkRefs.current.delete(link.href);
          }}
          className={`nav-link ${link.href === activeHref ? 'nav-link-active' : 'muted'}`}
        >
          {link.label}
          <PendingDot />
        </Link>
      ))}
      <span
        className="nav-indicator"
        aria-hidden="true"
        style={{
          left: 0,
          width: indicator?.width ?? 0,
          transform: `translateX(${indicator?.left ?? 0}px)`,
          opacity: indicator ? 1 : 0,
        }}
      />
    </nav>
  );
}
