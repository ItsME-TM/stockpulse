// Shown for any unknown page or stock symbol (404).
import Link from 'next/link';

export const metadata = { title: 'Not found' };

// Unknown page or stock symbol.
export default function NotFound() {
  return (
    <div className="card mx-auto max-w-lg space-y-3 text-center">
      <h1 className="page-title !text-xl">Page not found</h1>
      <p className="text-sm muted">The page or stock you asked for does not exist. Stock pages use the CSE symbol, for example JKH.N0000.</p>
      <div className="flex justify-center gap-2">
        <Link href="/screener" className="btn-primary">
          Find a stock
        </Link>
        <Link href="/" className="btn">
          Dashboard
        </Link>
      </div>
    </div>
  );
}
