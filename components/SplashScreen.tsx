'use client';

import { useEffect, useState } from 'react';

/** Total length of the intro, matching the CSS timeline in app/globals.css (.sp-splash). */
const SPLASH_MS = 1750;
const REDUCED_MOTION_MS = 700;
const WORD = 'StockPulse'.split('');

/**
 * Candles that grow behind the name: [body bottom %, body height %, wick bottom %, wick height %, up?]. A rough uptrend
 * with a few red days, drawn in the app's up (blue) and down (orange) colours.
 */
const CANDLES: ReadonlyArray<readonly [number, number, number, number, boolean]> = [
  [18, 14, 12, 26, true],
  [24, 10, 18, 22, false],
  [20, 16, 14, 28, true],
  [30, 12, 24, 24, true],
  [34, 9, 28, 20, false],
  [30, 18, 24, 30, true],
  [42, 12, 36, 24, true],
  [46, 8, 40, 18, false],
  [44, 18, 38, 30, true],
  [56, 12, 50, 22, true],
  [60, 10, 54, 22, false],
  [58, 20, 52, 32, true],
  [72, 14, 66, 26, true],
  [80, 16, 74, 26, true],
];

/**
 * Animated intro shown over the app while it loads. It is server-rendered and driven by CSS, so it starts on the very
 * first frame (before React loads) and the page keeps loading underneath it. Its first frame matches the iPhone launch
 * image (public/splash): the icon tile alone, centred on the page colour. Tap anywhere to skip.
 * With "Reduce Motion" on, it is a short, still fade.
 */
export default function SplashScreen() {
  const [state, setState] = useState<'playing' | 'leaving' | 'gone'>('playing');

  useEffect(() => {
    const alreadySeen = document.documentElement.getAttribute('data-splash') === 'off';
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = alreadySeen ? 0 : reduced ? REDUCED_MOTION_MS : SPLASH_MS;
    const timer = window.setTimeout(() => setState('gone'), delay);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (state !== 'leaving') return;
    const timer = window.setTimeout(() => setState('gone'), 260);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (state === 'gone') return null;

  return (
    <div
      className="sp-splash"
      data-leaving={state === 'leaving' ? '' : undefined}
      aria-hidden="true"
      onPointerDown={() => setState((current) => (current === 'playing' ? 'leaving' : current))}
    >
      <div className="sp-splash-glow" />

      {/* A pulse that runs across the screen and turns into a rising price line. */}
      <svg className="sp-splash-pulse" viewBox="0 0 400 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id="sp-splash-pulse-fade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#5b9dff" stopOpacity="0" />
            <stop offset="0.25" stopColor="#5b9dff" stopOpacity="0.7" />
            <stop offset="0.75" stopColor="#8b5cf6" stopOpacity="0.7" />
            <stop offset="1" stopColor="#8b5cf6" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          className="sp-splash-pulse-line"
          d="M0 62 L70 62 L84 62 L94 34 L106 86 L116 50 L124 62 L200 62 L240 56 L262 60 L292 44 L312 50 L346 30 L400 16"
          fill="none"
          stroke="url(#sp-splash-pulse-fade)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={100}
        />
      </svg>

      <div className="sp-splash-candles">
        {CANDLES.map(([bodyBottom, bodyHeight, wickBottom, wickHeight, up], index) => (
          <span key={index} className={up ? 'sp-splash-candle sp-splash-up' : 'sp-splash-candle sp-splash-down'} style={{ animationDelay: `${140 + index * 32}ms` }}>
            <span className="sp-splash-wick" style={{ bottom: `${wickBottom}%`, height: `${wickHeight}%` }} />
            <span className="sp-splash-body" style={{ bottom: `${bodyBottom}%`, height: `${bodyHeight}%` }} />
          </span>
        ))}
      </div>

      {/* A zero-size box at the screen's centre: the tile sits centred on it, like the launch image. */}
      <div className="sp-splash-group">
        <span className="sp-splash-ring" />
        <span className="sp-splash-ring sp-splash-ring-2" />
        <div className="sp-splash-tile">
          <svg viewBox="0 0 100 100" width="88" height="88" className="sp-splash-svg">
            <polyline points="16,68 36,48 52,60 82,28" fill="none" stroke="#ffffff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
            <polyline
              className="sp-splash-shine"
              points="16,68 36,48 52,60 82,28"
              fill="none"
              stroke="#ffc27a"
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={100}
            />
            <polygon className="sp-splash-arrow" points="86,22 86,44 66,26" fill="#e8890c" />
          </svg>
        </div>
        <div className="sp-splash-word">
          {WORD.map((letter, index) => (
            <span
              key={index}
              className={index >= 5 ? 'sp-splash-letter sp-splash-accent' : 'sp-splash-letter'}
              style={{ animationDelay: `${560 + index * 36}ms` }}
            >
              {letter}
            </span>
          ))}
          <span className="sp-splash-lk">LK</span>
        </div>
        <p className="sp-splash-tagline">Colombo Stock Exchange · Signals · News</p>
      </div>
    </div>
  );
}
