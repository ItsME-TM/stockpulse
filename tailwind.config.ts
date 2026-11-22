import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        // color-blind-safe signal palette (blue <-> orange), always paired with text labels
        strongbuy: '#0b5cad',
        buy: '#3d8fd6',
        hold: '#8a8f98',
        sell: '#e8890c',
        strongsell: '#b45309',
      },
    },
  },
  plugins: [],
};
export default config;
