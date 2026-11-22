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

export default function NavLinks({ links }: { links: NavLink[] }) {
  const pathname = usePathname();

  return (
    <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {links.map((link) => (
        <Link key={link.href} href={link.href} className={`nav-link ${isActive(pathname, link.href) ? 'nav-link-active' : 'muted'}`}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
