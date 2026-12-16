// Vitest (unit tests) setup: the @/ path alias and where test files live (tests/*.test.ts).
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname) } },
  // Components use React's automatic JSX (Next sets it at build time; tests that render a component need it too).
  esbuild: { jsx: 'automatic' },
  test: { include: ['tests/**/*.test.ts'] },
});
