// Clickable stock card: symbol, signal, price, your P&L and the main reason.
import Link from 'next/link';
import { SignalBadge, SignalChange } from './SignalBadge';
import { formatNumber, formatPercent } from '@/lib/db/queries';

interface StockCardProps {
  symbol: string;
  name: string;
  close: number | null;
  pnlPercent: number | null;
  signal?: string;
  previousSignal?: string;
  confidence?: number | null;
  reason?: string | null;
}

export function StockCard({ symbol, name, close, pnlPercent, signal, previousSignal, confidence, reason }: StockCardProps) {
  return (
    <Link href={`/stocks/${encodeURIComponent(symbol)}`} className="card card-interactive block">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">{symbol}</div>
          <div className="text-xs muted">{name}</div>
        </div>
        <SignalBadge signal={signal} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span>{formatNumber(close)}</span>
        {pnlPercent !== null && <span className={pnlPercent >= 0 ? 'text-up' : 'text-down'}>{formatPercent(pnlPercent)}</span>}
        {confidence !== null && confidence !== undefined && <span className="muted">conf. {Math.round(confidence * 100)}%</span>}
        <SignalChange current={signal} previous={previousSignal} />
      </div>
      {reason && <p className="mt-2 line-clamp-2 text-xs muted">{reason}</p>}
    </Link>
  );
}
