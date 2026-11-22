'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface NavLink {
  href: string;
  label: string;
}

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href + '/');
}

export default function NavLinks({ links, className = '' }: { links: NavLink[]; className?: string }) {
  const pathname = usePathname();

  // One scrollable row, so six links never wrap into a messy block on a phone.
  return (
    <nav className={`flex gap-x-5 overflow-x-auto whitespace-nowrap text-sm ${className}`}>
      {links.map((link) => (
        <Link key={link.href} href={link.href} className={`nav-link ${isActive(pathname, link.href) ? 'nav-link-active' : 'muted'}`}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
