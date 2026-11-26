// Signal pill (Strong Buy ... Strong Sell) and the "upgraded / downgraded" note.
const SIGNAL_STYLES: Record<string, { label: string; className: string }> = {
  STRONG_BUY: { label: 'Strong Buy', className: 'bg-strongbuy text-white' },
  BUY: { label: 'Buy', className: 'tone-up' },
  HOLD: { label: 'Hold', className: 'tone-neutral' },
  SELL: { label: 'Sell', className: 'tone-down' },
  STRONG_SELL: { label: 'Strong Sell', className: 'bg-strongsell text-white' },
};

// Color-blind-safe (blue vs orange) and always shows the text label too. Strong signals are solid, the others tinted.
export function SignalBadge({ signal }: { signal: string | null | undefined }) {
  const style = signal ? SIGNAL_STYLES[signal] : undefined;
  if (!style) return <span className="rounded-full tone-neutral px-2 py-0.5 text-xs font-semibold">No signal</span>;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${style.className}`}>{style.label}</span>;
}

const SIGNAL_RANK: Record<string, number> = { STRONG_SELL: -2, SELL: -1, HOLD: 0, BUY: 1, STRONG_BUY: 2 };

// "▲ upgraded" / "▼ downgraded" compared with the previous analysis.
export function SignalChange({ current, previous }: { current?: string; previous?: string }) {
  if (!current || !previous || current === previous) return null;
  const up = (SIGNAL_RANK[current] ?? 0) > (SIGNAL_RANK[previous] ?? 0);
  return (
    <span className="text-xs muted" title={`was ${previous}`}>
      {up ? '▲ upgraded' : '▼ downgraded'}
    </span>
  );
}
