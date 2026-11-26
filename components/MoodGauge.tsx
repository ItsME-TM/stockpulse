// Bar from bearish to bullish with a needle at today's market mood.
const MOOD_LABELS: Record<string, string> = { bullish: 'Bullish', neutral: 'Neutral', bearish: 'Bearish' };

// Horizontal gauge from -1 (bearish) to +1 (bullish), with the mood in text.
export function MoodGauge({ mood, score }: { mood: string | null | undefined; score: number | null | undefined }) {
  const value = Math.max(-1, Math.min(1, Number(score ?? 0)));
  const position = ((value + 1) / 2) * 100;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs muted">
        <span>Bearish</span>
        <span className="font-semibold" style={{ color: 'var(--ink)' }}>
          {mood ? MOOD_LABELS[mood] ?? mood : 'No brief yet'}
        </span>
        <span>Bullish</span>
      </div>
      <div className="relative h-2 rounded-full bg-gradient-to-r from-orange-500 via-slate-500 to-blue-500">
        <div className="gauge-needle absolute top-1/2 h-4 w-1.5 -translate-y-1/2 rounded bg-white shadow-[0_0_8px_rgb(255_255_255/0.6)]" style={{ left: `calc(${position}% - 3px)` }} />
      </div>
    </div>
  );
}
