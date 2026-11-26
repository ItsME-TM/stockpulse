// Tailwind setup: which files to scan, the font and the app colours (signals, up / down).
import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  // The site is dark only (colours live in app/globals.css), so dark: variants are not used.
  darkMode: 'class',
  theme: {
    extend: {
      // Plain border / border-t / divide-y use the theme line colour instead of Tailwind's light grey.
      borderColor: { DEFAULT: 'var(--line)' },
      fontFamily: {
        // Inter, loaded by next/font in app/layout.tsx
        sans: ['var(--font-sans)', ...defaultTheme.fontFamily.sans],
      },
      colors: {
        // color-blind-safe signal palette (blue <-> orange), always paired with text labels; tuned for the dark background
        strongbuy: '#2f6fe6',
        buy: '#5b9dff',
        hold: '#94a3b8',
        sell: '#f59e4b',
        strongsell: '#c2530f',
        // price went up / down (text): blue and orange, readable on the dark cards
        up: '#6aa8ff',
        down: '#f5a05a',
      },
    },
  },
  plugins: [],
};
export default config;
