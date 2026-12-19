'use client';

// A short confetti burst the first time you open the Performance page after your money reaches your wealth goal.
// Once per goal amount on each device (remembered in localStorage), never for people who turn animations off.
// Plain spans moved with transform and opacity: no library, nothing to download.
import { useEffect, useState } from 'react';

const PIECES = 28;
const SHOW_MS = 1700;
const COLORS = ['#5b9dff', '#8b5cf6', '#f5a05a', '#e6e9ef', '#2f6fe6'];

// Spread evenly round a half circle above the start point, with a little variety; the same layout every time.
function pieceStyle(index: number): React.CSSProperties {
  const angle = Math.PI * (0.08 + (0.84 * index) / (PIECES - 1)); // left to right across the top
  const reach = 70 + ((index * 37) % 60); // 70 to 130 px: stays inside a phone screen from the middle of the card
  return {
    background: COLORS[index % COLORS.length],
    animationDelay: `${(index % 5) * 30}ms`,
    ['--x' as string]: `${Math.round(-Math.cos(angle) * reach)}px`,
    ['--y' as string]: `${Math.round(-Math.sin(angle) * reach)}px`,
    ['--r' as string]: `${(index % 2 ? 1 : -1) * (180 + ((index * 53) % 360))}deg`,
  };
}

export function goalConfettiKey(goalRs: number): string {
  return `sp-goal-confetti-${Math.round(goalRs)}`;
}

export default function GoalConfetti({ goalRs }: { goalRs: number }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const key = goalConfettiKey(goalRs);
    try {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, new Date().toISOString());
    } catch {
      return; // private browsing without storage: skip rather than burst on every visit
    }
    setShow(true);
    const timer = setTimeout(() => setShow(false), SHOW_MS);
    return () => clearTimeout(timer);
  }, [goalRs]);

  if (!show) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: PIECES }, (_, index) => (
        <span key={index} className={index % 3 === 0 ? 'confetti-dot' : undefined} style={pieceStyle(index)} />
      ))}
    </div>
  );
}
