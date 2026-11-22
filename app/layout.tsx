import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { getCurrentUser } from '@/lib/db/session';
import { signOut } from './login/actions';

export const metadata: Metadata = {
  title: 'StockPulse LK',
  description: 'Daily Sri Lankan market news, AI summaries and buy/hold/sell signals for your CSE holdings.',
};

const NAV_LINKS = [
  { href: '/', label: 'Dashboard' },
  { href: '/market', label: 'Market' },
  { href: '/news', label: 'News' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/accuracy', label: 'Accuracy' },
  { href: '/admin', label: 'Admin' },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { user } = await getCurrentUser();

  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <header className="border-b" style={{ borderColor: 'var(--line)' }}>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
            <Link href="/" className="text-lg font-bold">
              StockPulse LK
            </Link>
            {user && (
              <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {NAV_LINKS.map((link) => (
                  <Link key={link.href} href={link.href} className="muted hover:underline">
                    {link.label}
                  </Link>
                ))}
              </nav>
            )}
            {user && (
              <form action={signOut} className="ml-auto">
                <button className="btn" type="submit">
                  Sign out
                </button>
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
