import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import { Inter } from 'next/font/google';
import './globals.css';
import { getCurrentUser } from '@/lib/db/session';
import { loadPriceDates } from '@/lib/db/latest';
import { signOut } from './login/actions';
import NavLinks from '@/components/NavLinks';
import MobileNav from '@/components/MobileNav';
import SubmitButton from '@/components/SubmitButton';
import NavigationProgress from '@/components/NavigationProgress';
import SplashScreen from '@/components/SplashScreen';
import { SPLASH_HEAD_SCRIPT } from '@/lib/splash';
import { appleStartupImages } from '@/lib/splashDevices';

// Inter: a clean screen font with clear numbers. next/font serves it from this site (no request to Google from the browser).
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });

export const metadata: Metadata = {
  // Each page sets its own title: the browser tab reads "Risk · StockPulse LK".
  title: { default: 'StockPulse LK', template: '%s · StockPulse LK' },
  description: 'Daily Sri Lankan market news, AI summaries and buy/hold/sell signals for your CSE holdings.',
  // Lets iPhone's "Add to Home Screen" open it like an app, with its own name and no Safari bars.
  // startupImage: the screen iOS shows while the app opens, one per iPhone size (public/splash). It matches the first
  // frame of the launch intro (components/SplashScreen.tsx), so the hand-off is seamless.
  appleWebApp: { capable: true, title: 'StockPulse', statusBarStyle: 'black-translucent', startupImage: appleStartupImages },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: '#0a0e16',
  colorScheme: 'dark',
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { user } = await getCurrentUser();
  // Date of the newest closing prices, shown in the footer so you know how fresh the numbers are (cached, shared).
  const pricesAsOf = user ? (await loadPriceDates()).latest : null;

  return (
    // suppressHydrationWarning: the head script below may add data-splash="off" before React loads.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Plays the launch intro once per app launch: hidden at once on reloads and later pages. */}
        <script dangerouslySetInnerHTML={{ __html: SPLASH_HEAD_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <SplashScreen />
        {/* useSearchParams needs a Suspense boundary */}
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <header className="site-header">
          {/* Phones: the logo. Desktop (signed in): no logo, just every tab and Sign out on one row (tabs wrap on narrow screens). */}
          <div className="page-width flex items-center gap-x-5">
            <Link href="/" className={`flex h-14 shrink-0 items-center gap-2.5 font-semibold tracking-tight ${user ? 'lg:hidden' : ''}`}>
              <span className="brand-mark" aria-hidden="true">
                <svg viewBox="0 0 100 100" className="h-4 w-4">
                  <polyline points="16,68 36,48 52,60 82,28" fill="none" stroke="#ffffff" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span>
                StockPulse <span className="muted font-medium">LK</span>
              </span>
            </Link>
            {user && <NavLinks className="hidden min-h-14 min-w-0 flex-1 flex-wrap py-2 lg:flex" />}
            {user && (
              <form action={signOut} className="ml-auto hidden shrink-0 lg:block">
                <SubmitButton pendingLabel="Signing out..." className="!px-3 !py-1 text-xs">
                  Sign out
                </SubmitButton>
              </form>
            )}
          </div>
        </header>
        <main id="main" tabIndex={-1} className={`page-width py-5 outline-none sm:py-6 ${user ? 'main-with-tab-bar' : ''}`}>
          {children}
        </main>
        <footer className={`page-width space-y-1 border-t pb-8 pt-5 text-xs muted ${user ? 'footer-with-tab-bar' : ''}`} style={{ borderColor: 'var(--line-soft)' }}>
          {pricesAsOf && <p>Prices as of the close on {pricesAsOf}. Numbers update once a day after the market closes.</p>}
          <p>
            Signals are AI-generated research aids, not financial advice. Free LLMs can be wrong or hallucinate. Do your own checking; you
            place trades yourself in ATrad.
          </p>
        </footer>
        {user && (
          <MobileNav
            footer={
              <form action={signOut}>
                <SubmitButton pendingLabel="Signing out..." className="w-full">
                  Sign out
                </SubmitButton>
              </form>
            }
          />
        )}
      </body>
    </html>
  );
}
