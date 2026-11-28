// Every page in the menu, in one place, so the desktop header (every page, by group) and the phone tab bar never drift apart.

export interface NavLink {
  href: string;
  label: string;
  inTabBar: boolean; // phones: one of the four buttons in the bottom bar (everything else is under "More")
}

export interface NavGroup {
  title: string;
  links: NavLink[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Markets',
    links: [
      { href: '/', label: 'Dashboard', inTabBar: true },
      { href: '/market', label: 'Market', inTabBar: true },
      { href: '/world', label: 'World', inTabBar: false },
      { href: '/screener', label: 'Screener', inTabBar: false },
      { href: '/ideas', label: 'Ideas', inTabBar: true },
      { href: '/news', label: 'News', inTabBar: false },
      { href: '/activity', label: 'Activity', inTabBar: false },
      { href: '/whales', label: 'Whales', inTabBar: false },
    ],
  },
  {
    title: 'Your money',
    links: [
      { href: '/portfolio', label: 'Portfolio', inTabBar: true },
      { href: '/risk', label: 'Risk', inTabBar: false },
      { href: '/performance', label: 'Performance', inTabBar: false },
      { href: '/wealth', label: 'Wealth', inTabBar: false },
    ],
  },
  {
    title: 'System',
    links: [
      { href: '/accuracy', label: 'Accuracy', inTabBar: false },
      { href: '/backtest', label: 'Backtest', inTabBar: false },
      { href: '/admin', label: 'Admin', inTabBar: false },
    ],
  },
];

export const ALL_NAV_LINKS: NavLink[] = NAV_GROUPS.flatMap((group) => group.links);

export function isActivePath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(href + '/');
}

// The menu entry for the page on screen (stock pages count as no tab).
export function activeLink(pathname: string): NavLink | null {
  return ALL_NAV_LINKS.find((link) => isActivePath(pathname, link.href)) ?? null;
}
