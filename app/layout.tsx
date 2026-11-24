import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import './globals.css';
import { getCurrentUser } from '@/lib/db/session';
import { signOut } from './login/actions';
import NavLinks from '@/components/NavLinks';
import SubmitButton from '@/components/SubmitButton';
import NavigationProgress from '@/components/NavigationProgress';

export const metadata: Metadata = {
  title: 'StockPulse LK',
  description: 'Daily Sri Lankan market news, AI summaries and buy/hold/sell signals for your CSE holdings.',
  // Lets iPhone's "Add to Home Screen" open it like an app, with its own name and no Safari bars.
  appleWebApp: { capable: true, title: 'StockPulse', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7f9' },
    { media: '(prefers-color-scheme: dark)', color: '#0f1216' },
  ],
  viewportFit: 'cover',
};

const NAV_LINKS = [
  { href: '/', label: 'Dashboard' },
  { href: '/market', label: 'Market' },
  { href: '/world', label: 'World' },
  { href: '/screener', label: 'Screener' },
  { href: '/news', label: 'News' },
  { href: '/activity', label: 'Activity' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/risk', label: 'Risk' },
  { href: '/performance', label: 'Performance' },
  { href: '/accuracy', label: 'Accuracy' },
  { href: '/admin', label: 'Admin' },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { user } = await getCurrentUser();

  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {/* useSearchParams needs a Suspense boundary */}
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <header className="border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
            <Link href="/" className="text-lg font-bold">
              StockPulse LK
            </Link>
            {user && (
              <NavLinks links={NAV_LINKS} className="order-last w-full sm:order-none sm:w-auto" />
            )}
            {user && (
              <form action={signOut} className="ml-auto">
                <SubmitButton pendingLabel="Signing out...">Sign out</SubmitButton>
              </form>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
        <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs muted">
          Signals are AI-generated research aids, not financial advice. Free LLMs can be wrong or hallucinate. Do your own checking; you place
          trades yourself in ATrad.
        </footer>
      </body>
    </html>
  );
}
